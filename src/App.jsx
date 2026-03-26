import { useEffect, useMemo, useRef, useState } from "react";

const API_URL = "http://127.0.0.1:8000";

const initialForm = {
  title: "",
  category: "supplement",
  target_name: "",
  time: "",
  notes: "",
};

function App() {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [timeNow, setTimeNow] = useState(new Date());
  const [reminders, setReminders] = useState([]);
  const [dueNow, setDueNow] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState(initialForm);
  const [categoryFilter, setCategoryFilter] = useState("all");

  const [voiceStatus, setVoiceStatus] = useState("Pronta");
  const [lastCommand, setLastCommand] = useState("Nenhum comando executado");
  const [assistantMessage, setAssistantMessage] = useState(
    "Olá. Eu sou a Aura, sua assistente pessoal."
  );
  const [assistantSource, setAssistantSource] = useState("local");
  const [tvMode, setTvMode] = useState(false);
  const [textCommand, setTextCommand] = useState("");
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [backendStatus, setBackendStatus] = useState("Conectando...");
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [debugMessage, setDebugMessage] = useState("Sistema iniciado.");

  const recognitionRef = useRef(null);
  const currentAudioRef = useRef(null);
  const lastDueAnnouncementRef = useRef("");

  useEffect(() => {
    const interval = setInterval(() => {
      setTimeNow(new Date());
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    fetchReminders();
    fetchDueNow();

    const refreshInterval = setInterval(() => {
      fetchReminders();
      fetchDueNow();
    }, 10000);

    return () => clearInterval(refreshInterval);
  }, []);

  useEffect(() => {
    function handleFullscreenChange() {
      const fullscreenActive = Boolean(document.fullscreenElement);
      setTvMode(fullscreenActive);

      if (!fullscreenActive) {
        document.body.style.cursor = "default";
      }
    }

    document.addEventListener("fullscreenchange", handleFullscreenChange);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!dueNow.length) {
      lastDueAnnouncementRef.current = "";
      return;
    }

    const first = dueNow[0];
    const key = `${first.id}-${first.time}-${first.done}`;
    if (lastDueAnnouncementRef.current === key) return;

    lastDueAnnouncementRef.current = key;

    const target = first.target_name ? ` para ${first.target_name}` : "";
    const message = `Atenção. Está na hora de ${first.title}${target}.`;

    setAssistantMessage(message);
    setAssistantSource("alerta");
    setDebugMessage(`Alerta ativo: ${message}`);

    if (audioEnabled) {
      playAuraAudio(message);
    }
  }, [dueNow, audioEnabled]);

  async function fetchReminders() {
    try {
      setLoading(true);
      setDebugMessage("Buscando lembretes...");

      const response = await fetch(`${API_URL}/reminders/`);

      if (!response.ok) {
        throw new Error(`Falha ao buscar lembretes: ${response.status}`);
      }

      const data = await response.json();
      setReminders(Array.isArray(data) ? data : []);
      setBackendStatus("Online");
      setDebugMessage("Lembretes carregados com sucesso.");
    } catch (error) {
      console.error("Erro ao buscar lembretes:", error);
      setBackendStatus("Erro");
      setDebugMessage(`Erro ao buscar lembretes: ${error.message}`);
    } finally {
      setLoading(false);
    }
  }

  async function fetchDueNow() {
    try {
      const response = await fetch(`${API_URL}/reminders/due-now`);

      if (!response.ok) {
        throw new Error("Falha ao buscar alertas atuais");
      }

      const data = await response.json();
      setDueNow(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error("Erro ao buscar due-now:", error);
      setDebugMessage(`Erro ao buscar alertas atuais: ${error.message}`);
    }
  }

  async function markAsDone(reminderId) {
    try {
      const response = await fetch(`${API_URL}/reminders/${reminderId}/done`, {
        method: "PATCH",
      });

      if (!response.ok) {
        throw new Error("Falha ao concluir lembrete");
      }

      await fetchReminders();
      await fetchDueNow();
      await auraReply(
        "Perfeito. Marquei esse lembrete como concluído.",
        "local"
      );
    } catch (error) {
      console.error("Erro ao concluir lembrete:", error);
      await auraReply(
        "Não consegui marcar esse lembrete como concluído.",
        "local"
      );
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();

    try {
      setSubmitting(true);

      const response = await fetch(`${API_URL}/reminders/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(form),
      });

      if (!response.ok) {
        throw new Error("Falha ao criar lembrete");
      }

      setForm(initialForm);
      await fetchReminders();
      await fetchDueNow();
      await auraReply("Lembrete salvo com sucesso.", "local");
      setActiveTab("lembretes");
    } catch (error) {
      console.error("Erro ao criar lembrete:", error);
      await auraReply("Não consegui salvar o lembrete.", "local");
    } finally {
      setSubmitting(false);
    }
  }

  function handleChange(e) {
    const { name, value } = e.target;

    setForm((prev) => ({
      ...prev,
      [name]: value,
    }));
  }

  function speakWithBrowser(text) {
    if (!("speechSynthesis" in window)) {
      setIsPlayingAudio(false);
      setDebugMessage("Navegador sem suporte a voz local.");
      return;
    }

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "pt-BR";
    utterance.rate = 0.95;
    utterance.pitch = 1.1;

    const voices = window.speechSynthesis.getVoices();
    const ptVoice =
      voices.find((voice) => voice.lang?.toLowerCase().includes("pt-br")) ||
      voices.find((voice) => voice.lang?.toLowerCase().includes("pt")) ||
      null;

    if (ptVoice) {
      utterance.voice = ptVoice;
    }

    utterance.onstart = () => {
      setIsPlayingAudio(true);
      setDebugMessage("Voz local do navegador tocando.");
    };

    utterance.onend = () => {
      setIsPlayingAudio(false);
      setDebugMessage("Voz local finalizada.");
    };

    utterance.onerror = () => {
      setIsPlayingAudio(false);
      setDebugMessage("Erro na voz local.");
    };

    window.speechSynthesis.speak(utterance);
  }

  async function playAuraAudio(text) {
    if (!audioEnabled) return;

    try {
      if (currentAudioRef.current) {
        currentAudioRef.current.pause();
        currentAudioRef.current = null;
      }

      setIsPlayingAudio(true);
      setDebugMessage("Tentando gerar áudio da Aura pela API...");

      const response = await fetch(`${API_URL}/assistant/speak`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text }),
      });

      if (!response.ok) {
        throw new Error("Áudio por API indisponível");
      }

      const audioBlob = await response.blob();

      if (!audioBlob || audioBlob.size === 0) {
        throw new Error("Áudio vazio");
      }

      const audioUrl = URL.createObjectURL(audioBlob);
      const audio = new Audio(audioUrl);

      currentAudioRef.current = audio;

      audio.onended = () => {
        URL.revokeObjectURL(audioUrl);
        currentAudioRef.current = null;
        setIsPlayingAudio(false);
        setDebugMessage("Áudio da API finalizado.");
      };

      audio.onerror = () => {
        URL.revokeObjectURL(audioUrl);
        currentAudioRef.current = null;
        setIsPlayingAudio(false);
        setDebugMessage("Erro ao tocar áudio da API. Usando voz local.");
        speakWithBrowser(text);
      };

      await audio.play();
      setDebugMessage("Áudio da API tocando.");
    } catch (error) {
      console.error("Fallback para voz local:", error);
      setDebugMessage("API de áudio indisponível. Usando voz local do navegador.");
      speakWithBrowser(text);
    }
  }

  async function auraReply(text, source = "local") {
    setAssistantMessage(text);
    setAssistantSource(source);
    setDebugMessage(`Resposta da Aura [${source}]: ${text}`);
    await playAuraAudio(text);
  }

  async function sendMessageToAssistant(message) {
    try {
      setDebugMessage(`Enviando para /assistant/chat: ${message}`);

      const response = await fetch(`${API_URL}/assistant/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message }),
      });

      setDebugMessage(`Status /assistant/chat: ${response.status}`);

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(errorText || "Falha ao conversar com a AURA");
      }

      const data = await response.json();
      const reply = data?.reply || "Não consegui responder agora.";
      const source = data?.source || "local";

      setBackendStatus("Online");
      await auraReply(reply, source);
      await fetchReminders();
      await fetchDueNow();
    } catch (error) {
      console.error("Erro ao conversar com a Aura:", error);
      setAssistantMessage("Tive um problema para processar sua solicitação.");
      setAssistantSource("erro");
      setBackendStatus("Erro");
      setDebugMessage(`Erro no chat: ${error.message}`);
    }
  }

  function startListening() {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert("Seu navegador não suporta reconhecimento de voz.");
      return;
    }

    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "pt-BR";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognitionRef.current = recognition;
    setVoiceStatus("Ouvindo...");
    setAssistantMessage("Estou ouvindo você.");
    setAssistantSource("voz");
    setDebugMessage("Reconhecimento de voz iniciado.");

    recognition.onresult = async (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript?.trim() || "";

      if (!transcript) {
        setVoiceStatus("Pronta");
        return;
      }

      setLastCommand(transcript);
      setVoiceStatus("Processando...");
      await sendMessageToAssistant(transcript);
      setVoiceStatus("Pronta");
    };

    recognition.onerror = async () => {
      setVoiceStatus("Erro de voz");
      setDebugMessage("Erro no reconhecimento de voz.");
      await auraReply("Tive um problema para entender sua voz.", "local");
    };

    recognition.onend = () => {
      setVoiceStatus("Pronta");
    };

    recognition.start();
  }

  async function activateTVMode() {
    try {
      const elem = document.documentElement;

      if (elem.requestFullscreen) {
        await elem.requestFullscreen();
      }

      document.body.style.cursor = "none";
      setTvMode(true);
    } catch (error) {
      console.error("Erro ao ativar modo TV:", error);
    }
  }

  async function exitTVMode() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }

      document.body.style.cursor = "default";
      setTvMode(false);
    } catch (error) {
      console.error("Erro ao sair do modo TV:", error);
    }
  }

  async function handleTextAssistantSubmit(e) {
    e.preventDefault();

    if (!textCommand.trim()) return;

    setLastCommand(textCommand);
    await sendMessageToAssistant(textCommand);
    setTextCommand("");
  }

  const pendingItems = useMemo(
    () => reminders.filter((item) => !item.done).length,
    [reminders]
  );

  const completedItems = useMemo(
    () => reminders.filter((item) => item.done).length,
    [reminders]
  );

  const petReminders = useMemo(
    () => reminders.filter((item) => item.category === "pet"),
    [reminders]
  );

  const medicines = useMemo(
    () => reminders.filter((item) => item.category === "medicine"),
    [reminders]
  );

  const supplements = useMemo(
    () => reminders.filter((item) => item.category === "supplement"),
    [reminders]
  );

  const petsMap = {};
  petReminders.forEach((item) => {
    const petName = item.target_name || "Pet";

    if (!petsMap[petName]) {
      petsMap[petName] = {
        name: petName,
        pending: 0,
        total: 0,
      };
    }

    petsMap[petName].total += 1;

    if (!item.done) {
      petsMap[petName].pending += 1;
    }
  });

  const pets = Object.values(petsMap);

  const filteredReminders = useMemo(() => {
    if (categoryFilter === "all") return reminders;
    if (categoryFilter === "pending") return reminders.filter((item) => !item.done);
    if (categoryFilter === "done") return reminders.filter((item) => item.done);
    return reminders.filter((item) => item.category === categoryFilter);
  }, [reminders, categoryFilter]);

  const historyItems = useMemo(() => {
    return reminders
      .filter((item) => item.done)
      .sort((a, b) => {
        const aDate = a.completed_at || "";
        const bDate = b.completed_at || "";
        return bDate.localeCompare(aDate);
      });
  }, [reminders]);

  return (
    <div className="min-h-screen bg-[#020617] text-slate-100">
      <div className="flex min-h-screen">
        {!tvMode && (
          <aside className="hidden w-72 border-r border-cyan-400/10 bg-slate-950/70 p-6 xl:block">
            <div className="mb-10">
              <div className="text-xs uppercase tracking-[0.35em] text-cyan-400/70">
                Aura Intelligence
              </div>
              <h1 className="mt-3 text-3xl font-bold text-cyan-300">AURA</h1>
              <p className="mt-2 text-sm text-slate-400">
                Sua assistente pessoal inteligente
              </p>
            </div>

            <nav className="space-y-3">
              <SidebarItem label="Dashboard" active={activeTab === "dashboard"} onClick={() => setActiveTab("dashboard")} />
              <SidebarItem label="Lembretes" active={activeTab === "lembretes"} onClick={() => setActiveTab("lembretes")} />
              <SidebarItem label="Pets" active={activeTab === "pets"} onClick={() => setActiveTab("pets")} />
              <SidebarItem label="Histórico" active={activeTab === "historico"} onClick={() => setActiveTab("historico")} />
            </nav>

            <div className="mt-10 rounded-3xl border border-cyan-400/10 bg-cyan-400/5 p-5">
              <div className="text-xs uppercase tracking-[0.25em] text-cyan-300/70">
                Sistema
              </div>
              <div className="mt-4 space-y-3">
                <MiniStatus label="Backend" value={backendStatus} />
                <MiniStatus label="Banco" value="Ativo" />
                <MiniStatus label="TV Mode" value={tvMode ? "Ativo" : "Pronto"} />
                <MiniStatus label="Voz" value={voiceStatus} />
                <MiniStatus
                  label="Áudio AURA"
                  value={audioEnabled ? (isPlayingAudio ? "Falando" : "Ativo") : "Desligado"}
                />
              </div>

              <button
                onClick={() => setAudioEnabled((prev) => !prev)}
                className="mt-4 w-full rounded-2xl border border-cyan-400/10 bg-slate-950/60 px-4 py-3 text-sm text-cyan-200"
              >
                {audioEnabled ? "Desativar áudio" : "Ativar áudio"}
              </button>
            </div>
          </aside>
        )}

        <main className={`flex-1 ${tvMode ? "p-3 md:p-4" : "p-4 md:p-6 xl:p-8"}`}>
          <header className="mb-6 rounded-[28px] border border-cyan-400/10 bg-slate-900/60 p-5 backdrop-blur-md">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
              <div>
                <div className="text-xs uppercase tracking-[0.35em] text-cyan-400/70">
                  Central Dashboard
                </div>
                <h2 className="mt-2 text-3xl font-bold text-white">
                  AURA Personal Assistant
                </h2>
                <p className="mt-2 text-sm text-slate-400">
                  Sua assistente de rotina, suplementação, medicação e cuidados com pets.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <div className="rounded-2xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-300">
                  Sistema ativo
                </div>

                <div className="rounded-2xl border border-cyan-400/10 bg-slate-950/60 px-5 py-3 text-right">
                  <div className="text-2xl font-bold text-cyan-200">
                    {timeNow.toLocaleTimeString("pt-BR")}
                  </div>
                  <div className="text-xs text-slate-400">
                    {timeNow.toLocaleDateString("pt-BR", {
                      weekday: "long",
                      day: "2-digit",
                      month: "long",
                      year: "numeric",
                    })}
                  </div>
                </div>
              </div>
            </div>
          </header>

          <section className="mb-4 rounded-2xl border border-amber-400/10 bg-amber-400/5 p-4 text-sm text-amber-200">
            Debug: {debugMessage}
          </section>

          {dueNow.length > 0 && (
            <section className="mb-6 rounded-[28px] border border-red-400/20 bg-red-400/10 p-5">
              <div className="text-xs uppercase tracking-[0.25em] text-red-300/80">
                Alerta imediato
              </div>
              <div className="mt-2 text-2xl font-bold text-red-200">
                {dueNow[0].title}
              </div>
              <div className="mt-2 text-sm text-red-100/80">
                {dueNow[0].target_name
                  ? `Destino: ${dueNow[0].target_name}`
                  : "Lembrete do usuário"}
              </div>
              <div className="mt-1 text-sm text-red-100/80">
                Horário: {dueNow[0].time}
              </div>

              <button
                onClick={() => markAsDone(dueNow[0].id)}
                className="mt-4 rounded-2xl border border-red-300/20 bg-red-400/15 px-4 py-3 text-sm font-semibold text-red-100 transition hover:bg-red-400/25"
              >
                Confirmar agora
              </button>
            </section>
          )}

          <section className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <MetricCard title="Lembretes totais" value={reminders.length} subtitle="Itens cadastrados" />
            <MetricCard title="Pendentes" value={pendingItems} subtitle="Aguardando execução" />
            <MetricCard title="Concluídos" value={completedItems} subtitle="Itens finalizados" />
            <MetricCard title="Pets ativos" value={pets.length} subtitle="Monitorados no sistema" />
          </section>

          {activeTab === "dashboard" && (
            <section className="grid grid-cols-1 gap-6 2xl:grid-cols-12">
              <div className="space-y-6 2xl:col-span-8">
                <Panel>
                  <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                    <div>
                      <div className="text-xs uppercase tracking-[0.3em] text-cyan-400/70">
                        Core Assistant
                      </div>
                      <h3 className="mt-2 text-2xl font-bold text-white">AURA ONLINE</h3>
                    </div>

                    <div className="flex flex-wrap gap-3">
                      <PrimaryButton label="Atualizar dados" onClick={async () => {
                        await fetchReminders();
                        await fetchDueNow();
                      }} />
                      <SecondaryButton label="Falar com AURA" onClick={startListening} />
                      {!tvMode ? (
                        <SecondaryButton label="Modo TV" onClick={activateTVMode} />
                      ) : (
                        <SecondaryButton label="Sair do modo TV" onClick={exitTVMode} />
                      )}
                      <SecondaryButton
                        label="AURA se apresentar"
                        onClick={() =>
                          auraReply(
                            "Olá. Eu sou a Aura, sua assistente pessoal. Estou pronta para ajudar você.",
                            "local"
                          )
                        }
                      />
                    </div>
                  </div>

                  <div className="relative overflow-hidden rounded-[32px] border border-cyan-400/10 bg-black/30 p-10">
                    <div className="relative max-w-2xl text-center mx-auto">
                      <div className="text-xs uppercase tracking-[0.35em] text-cyan-300/70">
                        Personal voice assistant
                      </div>

                      <div className="mt-4 text-6xl font-bold text-cyan-100">AURA</div>

                      <div className="mt-8 rounded-3xl border border-cyan-400/10 bg-slate-950/60 p-5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="text-xs uppercase tracking-[0.25em] text-cyan-400/70">
                            Resposta da assistente
                          </div>
                          <SourceBadge source={assistantSource} />
                        </div>

                        <div className="mt-3 text-lg font-medium text-cyan-100">
                          {assistantMessage}
                        </div>

                        <div className="mt-4 text-sm text-slate-400">Voz: {voiceStatus}</div>
                        <div className="mt-1 text-sm text-slate-500">
                          Último comando: {lastCommand}
                        </div>
                      </div>

                      <form onSubmit={handleTextAssistantSubmit} className="mt-6 flex gap-3">
                        <input
                          value={textCommand}
                          onChange={(e) => setTextCommand(e.target.value)}
                          placeholder="Digite para conversar com a Aura"
                          className="flex-1 rounded-2xl border border-cyan-400/10 bg-slate-950/60 px-4 py-3 text-slate-100 outline-none placeholder:text-slate-500"
                        />
                        <button
                          type="submit"
                          className="rounded-2xl border border-cyan-300/20 bg-cyan-400/15 px-4 py-3 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-400/25"
                        >
                          Enviar
                        </button>
                      </form>
                    </div>
                  </div>
                </Panel>

                <Panel>
                  <div className="mb-5">
                    <div className="text-xs uppercase tracking-[0.3em] text-cyan-400/70">
                      Create Reminder
                    </div>
                    <h3 className="mt-2 text-xl font-bold text-white">Novo lembrete</h3>
                  </div>

                  <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <Field
                      label="Título"
                      name="title"
                      value={form.title}
                      onChange={handleChange}
                      placeholder="Ex: Vitamina D"
                      required
                    />

                    <SelectField
                      label="Categoria"
                      name="category"
                      value={form.category}
                      onChange={handleChange}
                      options={[
                        { value: "supplement", label: "Suplemento" },
                        { value: "medicine", label: "Medicamento" },
                        { value: "pet", label: "Pet" },
                      ]}
                    />

                    <Field
                      label="Destino"
                      name="target_name"
                      value={form.target_name}
                      onChange={handleChange}
                      placeholder="Pessoa ou pet"
                    />

                    <Field
                      label="Horário"
                      name="time"
                      value={form.time}
                      onChange={handleChange}
                      type="time"
                      required
                    />

                    <div className="md:col-span-2">
                      <Field
                        label="Observações"
                        name="notes"
                        value={form.notes}
                        onChange={handleChange}
                        placeholder="Ex: tomar após refeição"
                      />
                    </div>

                    <div className="md:col-span-2">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full rounded-2xl border border-cyan-300/20 bg-cyan-400/15 px-5 py-4 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-400/25 disabled:opacity-60"
                      >
                        {submitting ? "Salvando..." : "Salvar lembrete"}
                      </button>
                    </div>
                  </form>
                </Panel>
              </div>

              <div className="space-y-6 2xl:col-span-4">
                <Panel>
                  <div className="text-xs uppercase tracking-[0.3em] text-cyan-400/70">
                    Quick analytics
                  </div>
                  <h3 className="mt-2 text-xl font-bold text-white">Resumo operacional</h3>

                  <div className="mt-5 space-y-3">
                    <InfoLine label="Suplementos" value={supplements.length} />
                    <InfoLine label="Medicamentos" value={medicines.length} />
                    <InfoLine label="Lembretes pet" value={petReminders.length} />
                    <InfoLine label="Pendências" value={pendingItems} />
                  </div>
                </Panel>
              </div>
            </section>
          )}

          {activeTab === "lembretes" && (
            <section className="space-y-6">
              <Panel>
                <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div>
                    <div className="text-xs uppercase tracking-[0.3em] text-cyan-400/70">
                      Reminder center
                    </div>
                    <h3 className="mt-2 text-xl font-bold text-white">Todos os lembretes</h3>
                  </div>

                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="rounded-2xl border border-cyan-400/10 bg-slate-950/60 px-4 py-3 text-slate-100 outline-none"
                  >
                    <option value="all">Todos</option>
                    <option value="supplement">Suplementos</option>
                    <option value="medicine">Medicamentos</option>
                    <option value="pet">Pets</option>
                    <option value="pending">Pendentes</option>
                    <option value="done">Concluídos</option>
                  </select>
                </div>

                {loading ? (
                  <EmptyState text="Carregando lembretes..." />
                ) : filteredReminders.length === 0 ? (
                  <EmptyState text="Nenhum lembrete encontrado para este filtro." />
                ) : (
                  <div className="space-y-4">
                    {filteredReminders.map((reminder) => (
                      <ReminderRow
                        key={reminder.id}
                        reminder={reminder}
                        onDone={markAsDone}
                      />
                    ))}
                  </div>
                )}
              </Panel>
            </section>
          )}

          {activeTab === "pets" && (
            <section className="space-y-6">
              <Panel>
                <div className="mb-5">
                  <div className="text-xs uppercase tracking-[0.3em] text-cyan-400/70">
                    Pet center
                  </div>
                  <h3 className="mt-2 text-xl font-bold text-white">Pets monitorados</h3>
                </div>

                {pets.length === 0 ? (
                  <EmptyState text="Nenhum pet monitorado ainda." />
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    {pets.map((pet) => (
                      <div
                        key={pet.name}
                        className="rounded-[28px] border border-cyan-400/10 bg-slate-950/50 p-5"
                      >
                        <div className="text-xl font-bold text-cyan-100">{pet.name}</div>
                        <div className="mt-2 text-sm text-slate-400">
                          Total de lembretes: {pet.total}
                        </div>
                        <div className="mt-1 text-sm text-slate-400">
                          Pendentes: {pet.pending}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </section>
          )}

          {activeTab === "historico" && (
            <section className="space-y-6">
              <Panel>
                <div className="mb-5">
                  <div className="text-xs uppercase tracking-[0.3em] text-cyan-400/70">
                    History
                  </div>
                  <h3 className="mt-2 text-xl font-bold text-white">Histórico de conclusões</h3>
                </div>

                {historyItems.length === 0 ? (
                  <EmptyState text="Nenhum lembrete concluído ainda." />
                ) : (
                  <div className="space-y-4">
                    {historyItems.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-[28px] border border-emerald-400/15 bg-emerald-400/5 p-5"
                      >
                        <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                          <div>
                            <div className="text-lg font-semibold text-white">{item.title}</div>
                            <div className="mt-1 text-sm text-slate-300">
                              Categoria: {item.category}
                            </div>
                            <div className="mt-1 text-sm text-slate-300">
                              Destino: {item.target_name || "-"}
                            </div>
                            <div className="mt-1 text-sm text-slate-300">
                              Horário planejado: {item.time}
                            </div>
                          </div>

                          <div className="text-sm text-emerald-300">
                            {item.completed_at
                              ? `Concluído em: ${new Date(item.completed_at).toLocaleString("pt-BR")}`
                              : "Concluído"}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Panel>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}

function SidebarItem({ label, active = false, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left text-sm transition ${
        active
          ? "border border-cyan-400/20 bg-cyan-400/10 text-cyan-200"
          : "border border-transparent bg-transparent text-slate-400 hover:border-cyan-400/10 hover:bg-cyan-400/5 hover:text-cyan-100"
      }`}
    >
      <span>{label}</span>
      {active && <span className="h-2 w-2 rounded-full bg-cyan-400" />}
    </button>
  );
}

function MiniStatus({ label, value }) {
  return (
    <div className="flex items-center justify-between rounded-2xl border border-cyan-400/10 bg-slate-950/50 px-4 py-3">
      <span className="text-sm text-slate-400">{label}</span>
      <span className="text-sm font-medium text-cyan-200">{value}</span>
    </div>
  );
}

function MetricCard({ title, value, subtitle }) {
  return (
    <div className="rounded-[28px] border border-cyan-400/10 bg-slate-900/60 p-5 backdrop-blur-md">
      <div className="text-sm text-slate-400">{title}</div>
      <div className="mt-3 text-4xl font-bold text-white">{value}</div>
      <div className="mt-2 text-xs uppercase tracking-[0.2em] text-cyan-400/70">
        {subtitle}
      </div>
    </div>
  );
}

function Panel({ children }) {
  return (
    <section className="rounded-[32px] border border-cyan-400/10 bg-slate-900/60 p-6 backdrop-blur-md">
      {children}
    </section>
  );
}

function InfoLine({ label, value }) {
  return (
    <div className="flex items-center justify-between rounded-2xl border border-cyan-400/10 bg-slate-950/50 px-4 py-3">
      <span className="text-sm text-slate-400">{label}</span>
      <span className="text-sm font-semibold text-cyan-100">{value}</span>
    </div>
  );
}

function Field({
  label,
  name,
  value,
  onChange,
  placeholder,
  required,
  type = "text",
}) {
  return (
    <label className="block">
      <div className="mb-2 text-sm text-slate-400">{label}</div>
      <input
        type={type}
        name={name}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        className="w-full rounded-2xl border border-cyan-400/10 bg-slate-950/60 px-4 py-3 text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-cyan-400/30"
      />
    </label>
  );
}

function SelectField({ label, name, value, onChange, options }) {
  return (
    <label className="block">
      <div className="mb-2 text-sm text-slate-400">{label}</div>
      <select
        name={name}
        value={value}
        onChange={onChange}
        className="w-full rounded-2xl border border-cyan-400/10 bg-slate-950/60 px-4 py-3 text-slate-100 outline-none transition focus:border-cyan-400/30"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function PrimaryButton({ label, onClick }) {
  return (
    <button
      onClick={onClick}
      className="rounded-2xl border border-cyan-300/20 bg-cyan-400/15 px-4 py-3 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-400/25"
    >
      {label}
    </button>
  );
}

function SecondaryButton({ label, onClick }) {
  return (
    <button
      onClick={onClick}
      className="rounded-2xl border border-cyan-400/10 bg-slate-950/60 px-4 py-3 text-sm font-semibold text-slate-200 transition hover:border-cyan-400/20 hover:text-cyan-100"
    >
      {label}
    </button>
  );
}

function ReminderRow({ reminder, onDone }) {
  return (
    <div
      className={`rounded-[28px] border p-5 ${
        reminder.done
          ? "border-emerald-400/15 bg-emerald-400/5"
          : "border-cyan-400/10 bg-slate-950/50"
      }`}
    >
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h4 className="text-lg font-semibold text-white">{reminder.title}</h4>
            <Badge text={reminder.category} done={reminder.done} />
          </div>

          <div className="mt-3 grid gap-2 text-sm text-slate-400 md:grid-cols-2">
            <div>Destino: {reminder.target_name || "-"}</div>
            <div>Horário: {reminder.time}</div>
            <div>Observação: {reminder.notes || "-"}</div>
            <div>Status: {reminder.done ? "Concluído" : "Pendente"}</div>
          </div>
        </div>

        {!reminder.done && (
          <button
            onClick={() => onDone(reminder.id)}
            className="rounded-2xl border border-cyan-300/20 bg-cyan-400/15 px-4 py-3 text-sm font-semibold text-cyan-100 transition hover:bg-cyan-400/25"
          >
            Marcar como concluído
          </button>
        )}
      </div>
    </div>
  );
}

function Badge({ text, done }) {
  return (
    <span
      className={`rounded-full px-3 py-1 text-xs font-medium uppercase tracking-[0.15em] ${
        done
          ? "border border-emerald-400/20 bg-emerald-400/10 text-emerald-300"
          : "border border-cyan-400/20 bg-cyan-400/10 text-cyan-300"
      }`}
    >
      {text}
    </span>
  );
}

function SourceBadge({ source }) {
  const styles =
    source === "openai"
      ? "border-emerald-400/20 bg-emerald-400/10 text-emerald-300"
      : source === "erro"
      ? "border-red-400/20 bg-red-400/10 text-red-300"
      : source === "alerta"
      ? "border-red-400/20 bg-red-400/10 text-red-300"
      : source === "voz"
      ? "border-cyan-400/20 bg-cyan-400/10 text-cyan-300"
      : "border-amber-400/20 bg-amber-400/10 text-amber-300";

  return (
    <span className={`rounded-full px-3 py-1 text-xs font-medium uppercase tracking-[0.15em] ${styles}`}>
      {source}
    </span>
  );
}

function EmptyState({ text }) {
  return (
    <div className="rounded-2xl border border-dashed border-cyan-400/10 bg-slate-950/40 p-6 text-sm text-slate-400">
      {text}
    </div>
  );
}

export default App;