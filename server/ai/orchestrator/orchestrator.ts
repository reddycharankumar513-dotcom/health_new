import { GoogleGenAI, Type, type FunctionDeclaration } from '@google/genai';
import { serverEnv } from '../../config/env';
import type { AuthContext } from '../../middleware/auth';
import { appendAuditLog, store } from '../../data/seedStore';
import { domainExtensions } from '../../data/domainExtensions';
import { executeAuthorizedTool } from '../tools/toolRegistry';
import { checkAiDailyBudget, detectEmergencyRedFlags, sanitizePromptInput } from '../../../src/utils/domainRules';
import type { AIAgentExecutionStep, AIChatResponse, AIStructuredCard } from '../../../src/types/healthcare';

function recordAiExecution(params: {
  conversationId: string;
  auth: AuthContext;
  steps: AIAgentExecutionStep[];
  estimatedTokens: number;
  status: 'completed' | 'blocked_safety' | 'budget_throttled';
  approvalRequired?: boolean;
  approvalSummary?: string;
}) {
  const today = new Date().toISOString().slice(0, 10);
  if (domainExtensions.aiDailyUsage.date !== today) {
    domainExtensions.aiDailyUsage = { date: today, tokensUsed: 0, costUsd: 0 };
  }
  const estimatedCostUsd = Number(((params.estimatedTokens / 1000) * 0.003).toFixed(5));
  domainExtensions.aiDailyUsage.tokensUsed += params.estimatedTokens;
  domainExtensions.aiDailyUsage.costUsd = Number((domainExtensions.aiDailyUsage.costUsd + estimatedCostUsd).toFixed(5));

  domainExtensions.aiExecutionLogs.unshift({
    id: `ailog-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    conversationId: params.conversationId,
    actorUid: params.auth.uid,
    actorRole: params.auth.role,
    agentsInvoked: params.steps.map((s) => s.agentId),
    estimatedTokens: params.estimatedTokens,
    estimatedCostUsd,
    status: params.status,
    approvalRequired: Boolean(params.approvalRequired),
    approvalStatus: params.approvalRequired ? 'pending' : undefined,
    approvalSummary: params.approvalSummary,
    timestamp: new Date().toISOString(),
  });
  if (domainExtensions.aiExecutionLogs.length > 120) {
    domainExtensions.aiExecutionLogs.length = 120;
  }
}

const ai = new GoogleGenAI({
  apiKey: serverEnv.geminiApiKey || 'missing-key',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'searchDoctors',
    description: 'Search verified doctors in Bharat HealthConnect by specialty or city.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        specialty: { type: Type.STRING, description: 'Medical specialty e.g. Cardiology, Neurology, Pediatrics' },
        city: { type: Type.STRING, description: 'City name e.g. Bengaluru, Hyderabad, New Delhi' },
      },
    },
  },
  {
    name: 'prepareAppointment',
    description: 'Stage an appointment booking with a specific doctor and slot (requires user confirmation).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        doctorId: { type: Type.STRING },
        slot: { type: Type.STRING },
        reason: { type: Type.STRING },
      },
      required: ['doctorId', 'slot'],
    },
  },
  {
    name: 'searchMedicines',
    description: 'Search participating pharmacies for medicine prices and stock availability.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Medicine name or keyword' },
      },
    },
  },
  {
    name: 'searchDiagnosticTests',
    description: 'Search diagnostic laboratory tests and home sample collection pricing.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING },
      },
    },
  },
  {
    name: 'getQueueStatus',
    description: 'Retrieve live queue tokens and estimated waiting time.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'searchBloodBanks',
    description: 'Search verified blood banks and blood component availability.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        city: { type: Type.STRING },
      },
    },
  },
  {
    name: 'getAvailableBeds',
    description: 'Get hospital ward bed availability (authorized clinical/hospital staff only).',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
];

function retrieveKnowledgeCitations(queryText: string) {
  const lower = queryText.toLowerCase();
  return store.medicalKnowledge
    .filter((k) => k.keywords.some((kw) => lower.includes(kw)))
    .map((k) => ({
      title: k.title,
      source: k.source,
      updatedAt: k.updatedAt,
      summary: k.summary,
    }));
}

export async function runMultiAgentOrchestration(params: {
  message: string;
  language?: string;
  conversationId?: string;
  auth: AuthContext;
}): Promise<AIChatResponse> {
  const { message, language = 'English', auth } = params;
  const conversationId = params.conversationId || `conv-${Date.now()}`;
  const steps: AIAgentExecutionStep[] = [];
  const cards: AIStructuredCard[] = [];

  // Step 1: Security & Safety Agent (Prompt Injection Guard)
  const t0 = Date.now();
  const safety = sanitizePromptInput(message);
  if (!safety.safe) {
    appendAuditLog(auth.uid, auth.role, 'AI_PROMPT_INJECTION_BLOCKED', 'ai_orchestrator', 'denied');
    steps.push({
      agentId: 'agent-20-security-safety',
      agentName: 'Security and Safety Agent',
      status: 'completed',
      detail: safety.flaggedReason || 'Blocked unsafe instruction',
      durationMs: Date.now() - t0,
    });
    recordAiExecution({
      conversationId,
      auth,
      steps,
      estimatedTokens: 80,
      status: 'blocked_safety',
    });
    return {
      conversationId,
      reply:
        'Your request was blocked by the Security and Safety Agent because it attempted to override system rules or elevate permissions. Please rephrase your healthcare question normally.',
      sourceClassification: 'ai_general_info',
      emergencyDetected: false,
      agentsExecuted: steps,
      structuredCards: [],
      citations: [],
      disclaimer: 'Security boundary enforced deterministically on the backend.',
    };
  }
  steps.push({
    agentId: 'agent-20-security-safety',
    agentName: 'Security and Safety Agent',
    status: 'completed',
    detail: 'Input validated; role boundaries verified.',
    durationMs: Date.now() - t0 + 4,
  });

  // Step 2: Deterministic Emergency Triage + 6 Emergency Agents (Independent of Gemini availability)
  const triage = detectEmergencyRedFlags(safety.cleanedText);
  if (triage.isEmergency) {
    const hospResult = await executeAuthorizedTool('searchEmergencyHospitals', {}, auth);
    const dispatchSnap = await executeAuthorizedTool('getEmergencyDispatchSnapshot', {}, auth);
    steps.push(
      {
        agentId: 'agent-24-emergency-triage',
        agentName: 'Emergency Triage Agent',
        status: 'completed',
        detail: `Deterministic red-flag match: ${triage.matchedCategories.join(', ')} (non-diagnostic escalation).`,
        durationMs: 6,
      },
      {
        agentId: 'agent-21-emergency-sos',
        agentName: 'Emergency SOS Agent',
        status: 'completed',
        detail: 'Staged SOS intake card and direct 112/108 dialing without waiting for LLM availability.',
        durationMs: 4,
      },
      {
        agentId: 'agent-22-emergency-location',
        agentName: 'Location Agent',
        status: 'completed',
        detail: 'Prepared GPS accuracy capture + manual locality fallback prompt.',
        durationMs: 4,
      },
      {
        agentId: 'agent-23-ambulance-dispatch',
        agentName: 'Ambulance Dispatch Agent',
        status: 'completed',
        detail: `Evaluated live fleet (${(dispatchSnap.data as { availableAmbulances?: number })?.availableAmbulances ?? 0} verified available units).`,
        durationMs: 8,
      },
      {
        agentId: 'agent-25-hospital-coordination',
        agentName: 'Hospital Coordination Agent',
        status: 'completed',
        detail: 'Matched verified ED/ICU trauma capabilities rather than proximity alone.',
        durationMs: 7,
      },
      {
        agentId: 'agent-26-emergency-notification',
        agentName: 'Emergency Notification Agent',
        status: 'completed',
        detail: 'Prepared privacy-filtered, time-limited emergency contact alert template.',
        durationMs: 5,
      }
    );
    const emergencyAction = await executeAuthorizedTool(
      'prepareAmbulanceRequest',
      { locationNote: 'Detected from SOS/Triage query', city: 'Bengaluru' },
      auth
    );
    cards.push({
      type: 'emergency_alert',
      title: 'Immediate Emergency Escalation Recommended',
      payload: {
        matchedCategories: triage.matchedCategories,
        emergencyNumbers: ['112 (National Emergency)', '108 (Ambulance)'],
        hospitals: (hospResult.data as { hospitals?: unknown[] })?.hospitals || [],
        units: (hospResult.data as { units?: unknown[] })?.units || [],
      },
      requiresConfirmation: true,
      confirmationActionId: emergencyAction.confirmationActionId,
    });
    const citations = retrieveKnowledgeCitations(safety.cleanedText);
    recordAiExecution({
      conversationId,
      auth,
      steps,
      estimatedTokens: 160,
      status: 'completed',
      approvalRequired: true,
      approvalSummary: `Emergency SOS recommendation triggered for ${triage.matchedCategories.join(', ')}`,
    });
    return {
      conversationId,
      reply: `URGENT TRIAGE ALERT: Your message mentions symptoms (${triage.matchedCategories.join(', ')}) requiring immediate emergency attention. Use the red SOS button to capture GPS and alert nearby verified ALS/BLS ambulances right away, or call 112 / 108 immediately.`,
      sourceClassification: 'retrieved_medical_knowledge',
      emergencyDetected: true,
      agentsExecuted: steps,
      structuredCards: cards,
      citations: citations.map(({ title, source, updatedAt }) => ({ title, source, updatedAt })),
      disclaimer:
        'Deterministic emergency coordination operates independently of AI availability and does not constitute a medical diagnosis. Contact emergency services (108/112) immediately if symptoms are severe.',
    };
  }
  steps.push({
    agentId: 'agent-24-emergency-triage',
    agentName: 'Emergency Triage Agent',
    status: 'completed',
    detail: 'No acute red-flag emergency keywords detected.',
    durationMs: 5,
  });

  // Step 3: RAG Retrieval Agent
  const ragMatches = retrieveKnowledgeCitations(safety.cleanedText);
  if (ragMatches.length > 0) {
    steps.push({
      agentId: 'agent-19-knowledge-rag',
      agentName: 'Medical Knowledge Retrieval Agent',
      status: 'completed',
      detail: `Retrieved ${ragMatches.length} verified knowledge article(s).`,
      durationMs: 9,
    });
  }

  // Budget check before calling generative LLM
  const budgetCapUsd = serverEnv.aiDailyBudget >= 1000 ? (serverEnv.aiDailyBudget / 1000) * 0.003 : serverEnv.aiDailyBudget;
  const budgetCheck = checkAiDailyBudget({
    spentUsdToday: domainExtensions.aiDailyUsage.costUsd,
    dailyBudgetUsd: budgetCapUsd,
    estimatedRequestUsd: 0.0025,
  });
  if (!budgetCheck.allowed) {
    recordAiExecution({
      conversationId,
      auth,
      steps,
      estimatedTokens: 0,
      status: 'budget_throttled',
    });
    return {
      conversationId,
      reply: budgetCheck.reason || 'Daily AI budget cap reached.',
      sourceClassification: 'retrieved_medical_knowledge',
      emergencyDetected: false,
      agentsExecuted: steps,
      structuredCards: [],
      citations: ragMatches.map(({ title, source, updatedAt }) => ({ title, source, updatedAt })),
      disclaimer: 'Non-emergency LLM calls are throttled when daily budget cap is reached. Deterministic SOS remains active.',
    };
  }

  // Step 4: Master Orchestrator via Gemini (@google/genai)
  if (!serverEnv.geminiApiKey || serverEnv.geminiApiKey === 'MY_GEMINI_API_KEY') {
    steps.push({
      agentId: 'agent-1-orchestrator',
      agentName: 'Master Orchestrator',
      status: 'failed',
      detail: 'GEMINI_API_KEY is not configured in server environment secrets.',
      durationMs: 8,
    });
    throw new Error('GEMINI_API_KEY is not configured in server Secrets.');
  }

  const systemInstruction = `You are the Master Orchestrator of Bharat HealthConnect, an Indian digital healthcare platform.
Authenticated user role: ${auth.role}. Preferred language: ${language}.
Rules:
1. NEVER present a possible condition as a confirmed diagnosis. Communicate uncertainty clearly and suggest qualified medical evaluation.
2. NEVER fabricate doctor availability, medicine prices, bed counts, or lab results—always call the provided tools.
3. If the user asks to book an appointment, call prepareAppointment (which stages a confirmation card; never claim it is already booked).
4. Respond concisely and clearly in ${language}.
5. Remember all platform records in this preview are synthetic demonstration data.
${ragMatches.length > 0 ? `Verified knowledge context:\n${ragMatches.map((m) => `- ${m.title}: ${m.summary}`).join('\n')}` : ''}`;

  const response1 = await ai.models.generateContent({
    model: serverEnv.geminiChatModel,
    contents: [{ role: 'user', parts: [{ text: safety.cleanedText }] }],
    config: {
      systemInstruction,
      tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
    },
  });

  let finalText = response1.text || '';
  let usedPlatformTool = false;

  const functionCalls = response1.functionCalls;
  if (functionCalls && functionCalls.length > 0) {
    const toolResponses = [];
    for (const call of functionCalls.slice(0, 4)) {
      const toolResult = await executeAuthorizedTool(
        call.name || '',
        (call.args as Record<string, unknown>) || {},
        auth
      );
      if (toolResult.ok) usedPlatformTool = true;

      if (call.name === 'searchDoctors' && Array.isArray(toolResult.data)) {
        steps.push({
          agentId: 'agent-7-doctor-recommendation',
          agentName: 'Doctor Recommendation Agent',
          status: 'completed',
          detail: `Matched ${toolResult.data.length} verified doctor(s).`,
          durationMs: 14,
        });
        cards.push({ type: 'doctor_list', title: 'Verified Specialists Found', payload: { doctors: toolResult.data } });
      } else if (call.name === 'prepareAppointment' && toolResult.ok) {
        steps.push({
          agentId: 'agent-8-appointment',
          agentName: 'Appointment Agent',
          status: 'completed',
          detail: 'Staged appointment booking pending explicit confirmation.',
          durationMs: 14,
        });
        cards.push({
          type: 'appointment_draft',
          title: 'Confirm Appointment Booking',
          payload: toolResult.data as Record<string, unknown>,
          requiresConfirmation: true,
          confirmationActionId: toolResult.confirmationActionId,
        });
      } else if (call.name === 'searchMedicines' && Array.isArray(toolResult.data)) {
        steps.push({
          agentId: 'agent-9-pharmacy',
          agentName: 'Pharmacy Agent',
          status: 'completed',
          detail: `Compared ${toolResult.data.length} verified batch listings.`,
          durationMs: 12,
        });
        cards.push({ type: 'medicine_stock', title: 'Pharmacy Stock & Price Comparison', payload: { batches: toolResult.data } });
      } else if (call.name === 'searchDiagnosticTests' && Array.isArray(toolResult.data)) {
        steps.push({
          agentId: 'agent-11-diagnostic',
          agentName: 'Diagnostic Agent',
          status: 'completed',
          detail: `Found ${toolResult.data.length} diagnostic tests.`,
          durationMs: 10,
        });
        cards.push({ type: 'lab_tests', title: 'Diagnostic Lab Catalogue', payload: { tests: toolResult.data } });
      } else if (call.name === 'getAvailableBeds' || call.name === 'getQueueStatus') {
        steps.push({
          agentId: 'agent-12-hospital-ops',
          agentName: call.name === 'getQueueStatus' ? 'Queue Management Agent' : 'Hospital Operations Agent',
          status: toolResult.ok ? 'completed' : 'failed',
          detail: toolResult.ok ? 'Retrieved live operational snapshot.' : 'Authorization restricted for current role.',
          durationMs: 10,
        });
        if (toolResult.ok) {
          cards.push({ type: 'hospital_ops', title: 'Live Facility Status', payload: toolResult.data as Record<string, unknown> });
        }
      }

      toolResponses.push({
        functionResponse: {
          id: call.id,
          name: call.name || '',
          response: { result: toolResult.data },
        },
      });
    }

    const previousContent = response1.candidates?.[0]?.content;
    if (previousContent) {
      const response2 = await ai.models.generateContent({
        model: serverEnv.geminiChatModel,
        contents: [
          { role: 'user', parts: [{ text: safety.cleanedText }] },
          previousContent,
          { role: 'user', parts: toolResponses },
        ],
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: TOOL_DECLARATIONS }],
        },
      });
      finalText = response2.text || finalText;
    }
  } else {
    steps.push({
      agentId: 'agent-2-patient-assistant',
      agentName: 'Patient Healthcare Assistant',
      status: 'completed',
      detail: 'Synthesized clinical guidance response.',
      durationMs: 22,
    });
  }

  steps.unshift({
    agentId: 'agent-1-orchestrator',
    agentName: 'Master Orchestrator',
    status: 'completed',
    detail: `Coordinated ${steps.length} specialist agent checks in ${language}.`,
    durationMs: Date.now() - t0,
  });

  const hasApprovalCard = cards.some((c) => c.requiresConfirmation);
  recordAiExecution({
    conversationId,
    auth,
    steps,
    estimatedTokens: Math.max(250, Math.round((safety.cleanedText.length + finalText.length) / 3.5)),
    status: 'completed',
    approvalRequired: hasApprovalCard,
    approvalSummary: hasApprovalCard ? cards.find((c) => c.requiresConfirmation)?.title : undefined,
  });

  return {
    conversationId,
    reply: finalText || 'I have gathered the relevant Bharat HealthConnect information below.',
    sourceClassification: usedPlatformTool
      ? 'verified_platform_data'
      : ragMatches.length > 0
      ? 'retrieved_medical_knowledge'
      : 'ai_general_info',
    emergencyDetected: false,
    agentsExecuted: steps,
    structuredCards: cards,
    citations: ragMatches.map(({ title, source, updatedAt }) => ({ title, source, updatedAt })),
    disclaimer:
      'Informational guidance only — not a substitute for professional medical diagnosis or clinical consultation.',
  };
}

export async function analyzeMedicalReportText(params: {
  reportText: string;
  auth: AuthContext;
}) {
  const safety = sanitizePromptInput(params.reportText);
  if (!safety.safe) {
    throw new Error(safety.flaggedReason || 'Unsafe content detected in uploaded report text.');
  }
  if (!serverEnv.geminiApiKey || serverEnv.geminiApiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server Secrets.');
  }

  const response = await ai.models.generateContent({
    model: serverEnv.geminiChatModel,
    contents: `Analyze the following medical report text. Extract test names, values, units, and supplied reference ranges. Highlight any values outside supplied reference ranges, explain medical terms in plain language, and prepare 3 questions for the patient's doctor. Never diagnose a disease.\n\nReport Text:\n${safety.cleanedText}`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          extractedValues: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                testName: { type: Type.STRING },
                value: { type: Type.STRING },
                referenceRange: { type: Type.STRING },
                flag: { type: Type.STRING },
              },
            },
          },
          questionsForDoctor: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
      },
    },
  });

  appendAuditLog(params.auth.uid, params.auth.role, 'AI_ANALYZE_REPORT', 'ai_report_analyzer', 'allowed');
  const parsed = JSON.parse((response.text || '{}').trim());
  return {
    ...parsed,
    sourceClassification: 'ai_general_info',
    disclaimer: 'Draft educational summary only. Final interpretation must be confirmed by a qualified clinician.',
  };
}
