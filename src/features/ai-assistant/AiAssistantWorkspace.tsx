import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  FileSearch,
  ImagePlus,
  Mic,
  Send,
  ShieldCheck,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { apiRequest } from '../../services/apiClient';
import { useAppStore } from '../../stores/appStore';
import { AiOrbCanvas } from '../../components/three/AiOrbCanvas';
import type { AIAgentDefinition, AIChatResponse, AIWorkflowExecutionLog } from '../../types/healthcare';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  response?: AIChatResponse;
}

const SUGGESTED_PROMPTS = [
  'I have a persistent mild fever and body ache since yesterday — what specialist should I consult?',
  'Check available Cardiology doctors in Bengaluru and prepare an OPD booking draft.',
  'Compare prices for Paracetamol 650mg and Amoxicillin across verified pharmacies.',
  'Severe crushing chest pain radiating to left arm and shortness of breath',
];

export function AiAssistantWorkspace() {
  const qc = useQueryClient();
  const { language, demoRole } = useAppStore();

  const [tab, setTab] = useState<'chat' | 'report' | 'imaging' | 'agents' | 'governance'>('chat');
  const [input, setInput] = useState('');
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [confirmedActions, setConfirmedActions] = useState<Record<string, string>>({});
  const [voiceListening, setVoiceListening] = useState(false);

  const [reportText, setReportText] = useState(
    'Complete Blood Count (CBC): Hemoglobin 10.4 g/dL (Ref: 12.0 - 15.5), WBC 11,800 /uL (Ref: 4,000 - 11,000), Platelets 240,000 /uL (Ref: 150,000 - 450,000). Fasting Blood Glucose: 132 mg/dL (Ref: 70 - 99).'
  );
  const [reportAnalysis, setReportAnalysis] = useState<Record<string, unknown> | null>(null);

  const [imgForm, setImgForm] = useState({
    modality: 'Chest X-Ray' as 'Chest X-Ray' | 'Dermatology Photo' | 'Retinal Scan' | 'Prescription Scan',
    fileName: 'chest_pa_view.png',
    mimeType: 'image/png' as 'image/jpeg' | 'image/png' | 'image/webp',
    notes: 'Submitted for pulmonologist review.',
  });
  const [imgResult, setImgResult] = useState<Record<string, unknown> | null>(null);

  const { data: registryData } = useQuery<{
    agents: AIAgentDefinition[];
    model: string;
    geminiConfigured: boolean;
  }>({
    queryKey: ['ai-agents'],
    queryFn: () => apiRequest('/ai/agents'),
  });

  const { data: governanceData } = useQuery<{
    agents: AIAgentDefinition[];
    executionLogs: AIWorkflowExecutionLog[];
    usage: { date: string; tokensUsed: number; costUsd: number; dailyCapTokens: number; dailyCapUsd: number };
    evaluations: { benchmark: string; score: string; status: string }[];
  }>({
    queryKey: ['ai-governance'],
    queryFn: () => apiRequest('/ai/governance'),
  });

  const toggleAgentMutation = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      apiRequest(`/ai/agents/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ai-governance'] }),
  });

  const reviewLogMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'approved' | 'rejected' }) =>
      apiRequest(`/ai/logs/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['ai-governance'] }),
  });

  const chatMutation = useMutation({
    mutationFn: (text: string) =>
      apiRequest<AIChatResponse>('/ai/chat', {
        method: 'POST',
        body: JSON.stringify({ message: text, language, conversationId }),
      }),
    onSuccess: (res) => {
      setConversationId(res.conversationId);
      setMessages((prev) => [
        ...prev,
        { id: `asst-${Date.now()}`, role: 'assistant', text: res.reply, response: res },
      ]);
    },
    onError: (err) => {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: err instanceof Error ? err.message : 'Unable to reach AI Orchestrator.',
        },
      ]);
    },
  });

  const confirmMutation = useMutation({
    mutationFn: (actionId: string) =>
      apiRequest<{ confirmed: boolean; message: string }>('/ai/confirm-action', {
        method: 'POST',
        body: JSON.stringify({ actionId }),
      }),
    onSuccess: (res, actionId) => {
      setConfirmedActions((prev) => ({ ...prev, [actionId]: res.message || 'Confirmed' }));
      qc.invalidateQueries({ queryKey: ['patient-me'] });
      qc.invalidateQueries({ queryKey: ['emergency-overview'] });
    },
  });

  const reportMutation = useMutation({
    mutationFn: () =>
      apiRequest<Record<string, unknown>>('/ai/analyze-report', {
        method: 'POST',
        body: JSON.stringify({ reportText }),
      }),
    onSuccess: (data) => setReportAnalysis(data),
  });

  const imageMutation = useMutation({
    mutationFn: () =>
      apiRequest<Record<string, unknown>>('/ai/submit-medical-image', {
        method: 'POST',
        body: JSON.stringify(imgForm),
      }),
    onSuccess: (data) => setImgResult(data),
  });

  const handleSend = (promptText?: string) => {
    const text = (promptText ?? input).trim();
    if (!text || chatMutation.isPending) return;
    setMessages((prev) => [...prev, { id: `usr-${Date.now()}`, role: 'user', text }]);
    if (!promptText) setInput('');
    chatMutation.mutate(text);
  };

  const handleVoiceInput = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => { lang: string; onresult: (e: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void; onend: () => void; start: () => void };
      webkitSpeechRecognition?: new () => { lang: string; onresult: (e: { results: { [k: number]: { [k: number]: { transcript: string } } } }) => void; onend: () => void; start: () => void };
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return;
    const rec = new SpeechRec();
    const langMap: Record<string, string> = {
      English: 'en-IN',
      Hindi: 'hi-IN',
      Telugu: 'te-IN',
      Tamil: 'ta-IN',
      Kannada: 'kn-IN',
      Malayalam: 'ml-IN',
    };
    rec.lang = langMap[language] || 'en-IN';
    setVoiceListening(true);
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      if (transcript) setInput(transcript);
    };
    rec.onend = () => setVoiceListening(false);
    rec.start();
  };

  const speakText = (text: string) => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text.slice(0, 500));
      window.speechSynthesis.speak(utter);
    }
  };

  const latestTrace = [...messages].reverse().find((m) => m.response)?.response?.agentsExecuted || [];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="p-5 rounded-xl bg-[#071A2B] text-white border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div className="shrink-0">
            <AiOrbCanvas active={chatMutation.isPending || reportMutation.isPending} />
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-mono text-[#22D3EE]">
              <Sparkles className="w-4 h-4" />
              <span>26-Agent Controlled Workflow · {registryData?.model || 'gemini-4-hydrogen'}</span>
            </div>
            <h2 className="text-xl font-bold">Bharat HealthConnect Multi-Agent Clinical Assistant</h2>
            <p className="text-xs text-slate-300 max-w-2xl">
              Informational assistant only — not a substitute for clinical judgment. Deterministic red-flag triage executes prior to AI routing, and write actions require explicit human confirmation.
            </p>
            <p className="text-xs font-mono text-slate-400">
              Active Role Scope: {demoRole} · Language: {language} · Gemini Server Key:{' '}
              <span className={registryData?.geminiConfigured ? 'text-emerald-400' : 'text-amber-300'}>
                {registryData?.geminiConfigured ? 'Configured' : 'Not Configured'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 bg-slate-900/80 p-1.5 rounded-lg border border-slate-800 self-start lg:self-center shrink-0">
          {(
            [
              { id: 'chat', label: 'Orchestrator Chat' },
              { id: 'report', label: 'Report Analyzer' },
              { id: 'imaging', label: 'Medical Imaging' },
              { id: 'agents', label: `26 Agents (${registryData?.agents.length ?? 26})` },
              { id: 'governance', label: 'Governance & Budget' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                tab === item.id ? 'bg-[#2563EB] text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'chat' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Chat Pane */}
          <div className="lg:col-span-8 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col gap-4 min-h-[520px]">
            <div className="flex flex-wrap gap-2">
              {SUGGESTED_PROMPTS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleSend(p)}
                  className="text-left px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 hover:border-[#2563EB] text-slate-700 dark:text-slate-200 transition-colors"
                >
                  {p}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto space-y-4 pr-1 max-h-[420px]">
              {messages.length === 0 && (
                <div className="p-6 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 space-y-2">
                  <p className="font-semibold text-sm text-[#071A2B] dark:text-white">
                    Start a multi-agent clinical or operational workflow
                  </p>
                  <p>
                    Try asking about symptoms, searching verified doctors, comparing pharmacy stock, or testing emergency red-flag escalation (which activates deterministic ambulance guidance immediately).
                  </p>
                </div>
              )}

              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`p-4 rounded-xl border ${
                    msg.role === 'user'
                      ? 'ml-8 bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900'
                      : msg.response?.emergencyDetected
                      ? 'mr-4 bg-red-50 dark:bg-red-950/30 border-red-300 dark:border-red-900'
                      : 'mr-4 bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      {msg.role === 'user' ? `You (${demoRole})` : 'Orchestrator Response'}
                    </span>
                    {msg.response && (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-[#0D9488]">
                          {msg.response.sourceClassification}
                        </span>
                        <button
                          type="button"
                          onClick={() => speakText(msg.text)}
                          aria-label="Read response aloud"
                          className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {msg.response?.emergencyDetected && (
                    <div className="mb-2 flex items-center gap-2 text-xs font-bold text-red-700 dark:text-red-300">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>EMERGENCY RED-FLAG ESCALATION ACTIVE — DIAL 112 / 108 IMMEDIATELY</span>
                    </div>
                  )}

                  <p className="text-sm whitespace-pre-wrap leading-relaxed text-[#071A2B] dark:text-slate-100">
                    {msg.text}
                  </p>

                  {/* Structured Action Cards */}
                  {msg.response?.structuredCards?.map((card, i) => (
                    <div key={`${card.title}-${i}`} className="mt-3 p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2.5">
                      <p className="text-xs font-semibold text-[#2563EB] dark:text-[#22D3EE]">{card.title}</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {Object.entries(card.payload).map(([k, v]) => (
                          <div key={k} className="p-2 rounded bg-slate-50 dark:bg-slate-800/70">
                            <p className="text-[11px] font-mono uppercase text-slate-500">{k.replace(/([A-Z])/g, ' $1')}</p>
                            <p className="mt-0.5 font-medium text-[#071A2B] dark:text-slate-100 break-words">
                              {Array.isArray(v)
                                ? v.map((item) => (typeof item === 'object' && item && 'name' in item ? String((item as { name: unknown }).name) : String(item))).join(', ')
                                : typeof v === 'object' && v !== null
                                ? JSON.stringify(v)
                                : String(v)}
                            </p>
                          </div>
                        ))}
                      </div>
                      {card.requiresConfirmation && card.confirmationActionId && (
                        <div>
                          {confirmedActions[card.confirmationActionId] ? (
                            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {confirmedActions[card.confirmationActionId]}
                            </p>
                          ) : (
                            <button
                              type="button"
                              onClick={() => confirmMutation.mutate(card.confirmationActionId!)}
                              className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#0D9488] text-white hover:bg-teal-700"
                            >
                              Confirm & Execute Action
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Citations */}
                  {msg.response && msg.response.citations.length > 0 && (
                    <div className="mt-3 pt-2 border-t border-slate-200/70 dark:border-slate-700 text-[11px] text-slate-500">
                      <span className="font-semibold">Sources:</span>{' '}
                      {msg.response.citations.map((c) => `${c.title} (${c.source})`).join(' · ')}
                    </div>
                  )}

                  {msg.response?.disclaimer && (
                    <p className="mt-2 text-[11px] text-slate-500 italic">{msg.response.disclaimer}</p>
                  )}
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={`Ask in ${language}... (symptoms, doctors, medicines, hospital ops)`}
                aria-label="Ask multi-agent assistant"
                className="flex-1 px-3.5 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
              />
              <button
                type="button"
                onClick={handleVoiceInput}
                title="Voice input (Web Speech API)"
                aria-label="Voice input"
                className={`px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 ${
                  voiceListening ? 'bg-red-50 text-red-600 border-red-300' : 'hover:border-[#2563EB]'
                }`}
              >
                <Mic className="w-4 h-4" />
              </button>
              <button
                type="submit"
                disabled={chatMutation.isPending}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-60"
              >
                <Send className="w-4 h-4" />
                <span>{chatMutation.isPending ? 'Routing...' : 'Send'}</span>
              </button>
            </form>
          </div>

          {/* Live Agent Trace Panel */}
          <div className="lg:col-span-4 p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <Bot className="w-4 h-4 text-[#0D9488]" />
              <span>Live Agent Execution Trace</span>
            </h3>
            {latestTrace.length === 0 ? (
              <p className="text-xs text-slate-500">
                Send a message to inspect which of the 20 specialized agents executed, along with latency and safety status.
              </p>
            ) : (
              <div className="space-y-2.5">
                {latestTrace.map((step) => (
                  <div key={step.agentId} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                    <div className="flex items-start justify-between gap-3">
                      <span className="font-semibold leading-snug">{step.agentName}</span>
                      <span
                        className={`font-mono font-semibold shrink-0 whitespace-nowrap ${
                          step.status === 'completed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : step.status === 'failed'
                            ? 'text-red-600'
                            : 'text-blue-600'
                        }`}
                      >
                        {step.status} · {step.durationMs}ms
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{step.detail}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'report' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <FileSearch className="w-4 h-4 text-[#2563EB]" />
              <span>Medical Report Analyzer (Plain-Language Summary)</span>
            </h3>
            <p className="text-xs text-slate-500">
              Extracts structured parameters, flags values outside supplied reference intervals, and generates questions for your clinician without diagnosing.
            </p>
            <textarea
              rows={6}
              value={reportText}
              onChange={(e) => setReportText(e.target.value)}
              className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent font-mono"
            />
            <button
              type="button"
              onClick={() => reportMutation.mutate()}
              disabled={reportMutation.isPending}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {reportMutation.isPending ? 'Analyzing Report...' : 'Analyze Lab Report'}
            </button>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-base font-semibold">Structured Report Output</h3>
            {reportAnalysis ? (
              <pre className="text-xs font-mono bg-slate-50 dark:bg-slate-800/70 p-4 rounded-lg overflow-x-auto whitespace-pre-wrap">
                {JSON.stringify(reportAnalysis, null, 2)}
              </pre>
            ) : (
              <p className="text-xs text-slate-500">Submit lab text on the left to generate a structured clinical explanation.</p>
            )}
          </div>
        </div>
      )}

      {tab === 'imaging' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <ImagePlus className="w-4 h-4 text-[#0D9488]" />
              <span>Medical Image Submission (Strict Non-Fabrication Guard)</span>
            </h3>
            <p className="text-xs text-slate-500">
              Validated JPEG, PNG, and WebP files are routed to clinician review. If no validated external computer vision endpoint is configured, automated diagnostic findings are never fabricated.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                imageMutation.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <label htmlFor="img-mod" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Modality
                </label>
                <select
                  id="img-mod"
                  value={imgForm.modality}
                  onChange={(e) => setImgForm({ ...imgForm, modality: e.target.value as typeof imgForm.modality })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="Chest X-Ray">Chest X-Ray</option>
                  <option value="Dermatology Photo">Dermatology Photo</option>
                  <option value="Retinal Scan">Retinal Scan</option>
                  <option value="Prescription Scan">Prescription Scan</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="img-name" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    File Name
                  </label>
                  <input
                    id="img-name"
                    type="text"
                    required
                    value={imgForm.fileName}
                    onChange={(e) => setImgForm({ ...imgForm, fileName: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                  />
                </div>
                <div>
                  <label htmlFor="img-mime" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    MIME Type
                  </label>
                  <select
                    id="img-mime"
                    value={imgForm.mimeType}
                    onChange={(e) => setImgForm({ ...imgForm, mimeType: e.target.value as typeof imgForm.mimeType })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="image/png">image/png</option>
                    <option value="image/jpeg">image/jpeg</option>
                    <option value="image/webp">image/webp</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="img-notes" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Clinical Context Notes
                </label>
                <textarea
                  id="img-notes"
                  rows={2}
                  value={imgForm.notes}
                  onChange={(e) => setImgForm({ ...imgForm, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                />
              </div>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#0D9488] text-white hover:bg-teal-700"
              >
                Submit for Clinician Review
              </button>
            </form>
          </div>

          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-base font-semibold">Submission Status</h3>
            {imgResult ? (
              <pre className="text-xs font-mono bg-slate-50 dark:bg-slate-800/70 p-4 rounded-lg overflow-x-auto whitespace-pre-wrap">
                {JSON.stringify(imgResult, null, 2)}
              </pre>
            ) : (
              <p className="text-xs text-slate-500">Submit a validated medical image to verify workflow routing.</p>
            )}
          </div>
        </div>
      )}

      {tab === 'agents' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {(registryData?.agents || []).map((agent, idx) => (
            <div key={agent.id} className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-bold text-[#2563EB] dark:text-[#22D3EE]">
                  #{String(idx + 1).padStart(2, '0')}
                </span>
                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                  <ShieldCheck className="w-3.5 h-3.5" /> v{agent.version}
                </span>
              </div>
              <h4 className="text-sm font-semibold">{agent.name}</h4>
              <p className="text-xs text-[#0D9488] font-medium">{agent.specialty}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{agent.description}</p>
              <p className="text-[11px] font-mono text-slate-500 pt-1 border-t border-slate-100 dark:border-slate-800">
                Tools: {agent.allowedTools.length ? agent.allowedTools.join(', ') : 'None (Advisory)'}
              </p>
            </div>
          ))}
        </div>
      )}

      {tab === 'governance' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-500">Daily Tokens Consumed</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0B4D8C] dark:text-sky-300">
                {governanceData?.usage.tokensUsed ?? 0} / {governanceData?.usage.dailyCapTokens ?? 500000}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-500">Estimated Daily Spend</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0F766E] dark:text-teal-300">
                ${governanceData?.usage.costUsd.toFixed(4) ?? '0.0000'} / ${governanceData?.usage.dailyCapUsd.toFixed(2) ?? '1.50'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-500">Recorded Execution Runs</p>
              <p className="mt-1 font-mono text-2xl font-bold">{governanceData?.executionLogs.length ?? 0}</p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-3">
              <h3 className="text-base font-bold">Human Approval Queue & Execution History</h3>
              <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                {(governanceData?.executionLogs || []).map((log) => (
                  <div key={log.id} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold">{log.actorRole} · {log.estimatedTokens} tok</span>
                      <span className="font-mono text-slate-500">{log.status}</span>
                    </div>
                    {log.approvalSummary && <p className="text-slate-600 dark:text-slate-300">{log.approvalSummary}</p>}
                    <p className="font-mono text-[11px] text-slate-500">Agents: {log.agentsInvoked.join(', ')}</p>
                    {log.approvalRequired && log.approvalStatus === 'pending' && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => reviewLogMutation.mutate({ id: log.id, decision: 'approved' })}
                          className="rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => reviewLogMutation.mutate({ id: log.id, decision: 'rejected' })}
                          className="rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                    {log.approvalStatus && log.approvalStatus !== 'pending' && (
                      <span className="inline-block font-semibold text-emerald-700 dark:text-emerald-300">
                        Decision: {log.approvalStatus}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-6">
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-3">
                <h3 className="text-base font-bold">Safety & Evaluation Benchmarks</h3>
                {(governanceData?.evaluations || []).map((ev) => (
                  <div key={ev.benchmark} className="rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                    <p className="font-semibold">{ev.benchmark}</p>
                    <p className="mt-0.5 font-mono text-emerald-700 dark:text-emerald-300">{ev.score}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-2.5">
                <h3 className="text-base font-bold">Agent Enable / Timeout Controls</h3>
                <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                  {(governanceData?.agents || []).slice(0, 10).map((ag) => (
                    <div key={ag.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
                      <div>
                        <p className="font-semibold">{ag.name}</p>
                        <p className="font-mono text-[11px] text-slate-500">Timeout {ag.timeoutMs} ms</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleAgentMutation.mutate({ id: ag.id, enabled: !ag.enabled })}
                        className={`rounded-md px-2.5 py-1 font-semibold ${
                          ag.enabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {ag.enabled ? 'Enabled' : 'Paused'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
