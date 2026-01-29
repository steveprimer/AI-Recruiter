"use client";
import { useState, useRef, useEffect } from "react";
import {
  Mic,
  PhoneOff,
  Upload,
  Bot,
  AlertCircle,
  FileText,
  CheckCircle,
  XCircle,
} from "lucide-react";

// --- GLOBAL AUDIO VARIABLES ---
let audioContext: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let mediaRecorder: MediaRecorder | null = null;
let audioChunks: Blob[] = [];
let silenceTimer: NodeJS.Timeout | null = null;
let animationFrameId: number | null = null;

export default function Home() {
  // --- STATE ---
  const [resumeText, setResumeText] = useState<string | null>(null);
  const [status, setStatus] = useState<
    "idle" | "listening" | "thinking" | "speaking" | "generating_report"
  >("idle");
  const [history, setHistory] = useState<{ role: string; content: string }[]>(
    [],
  );
  const [volume, setVolume] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isCallActive, setIsCallActive] = useState(false);
  const [report, setReport] = useState<any | null>(null);

  // --- REFS ---
  const isCallActiveRef = useRef(false);
  const streamRef = useRef<MediaStream | null>(null);

  const SILENCE_THRESHOLD = 10;
  const SILENCE_DURATION = 1500;

  useEffect(() => {
    isCallActiveRef.current = isCallActive;
  }, [isCallActive]);

  // --- 1. RESUME UPLOAD ---
  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setStatus("thinking");
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch("/api/parse-resume", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.error);
      setResumeText(JSON.stringify(data.data));
      setStatus("idle");
    } catch (e: any) {
      setErrorMsg(e.message);
      setStatus("idle");
    }
  };

  // --- 2. AUDIO ENGINE ---
  const startListening = async () => {
    try {
      if (!audioContext) {
        const AudioContextClass =
          window.AudioContext || (window as any).webkitAudioContext;
        audioContext = new AudioContextClass();
      }
      if (audioContext.state === "suspended") await audioContext.resume();

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setStatus("listening");

      analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      const source = audioContext.createMediaStreamSource(stream);
      source.connect(analyser);

      mediaRecorder = new MediaRecorder(stream);
      audioChunks = [];

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunks.push(event.data);
      };

      mediaRecorder.onstop = async () => {
        if (audioChunks.length > 0 && isCallActiveRef.current) {
          const audioBlob = new Blob(audioChunks, { type: "audio/wav" });
          await processAudio(audioBlob);
        }
      };

      mediaRecorder.start();
      detectSilence();
    } catch (err) {
      setErrorMsg("Microphone failed.");
      setIsCallActive(false);
    }
  };

  const stopListening = () => {
    if (mediaRecorder && mediaRecorder.state !== "inactive")
      mediaRecorder.stop();
    if (animationFrameId) cancelAnimationFrame(animationFrameId);
    if (silenceTimer) clearTimeout(silenceTimer);
  };

  // --- 3. VAD LOGIC ---
  const detectSilence = () => {
    if (!analyser) return;
    const dataArray = new Uint8Array(analyser.frequencyBinCount);

    const loop = () => {
      if (mediaRecorder?.state !== "recording") return;
      analyser!.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
      const avgVolume = Math.floor(sum / dataArray.length);
      setVolume(avgVolume);

      if (avgVolume > SILENCE_THRESHOLD) {
        if (silenceTimer) {
          clearTimeout(silenceTimer);
          silenceTimer = null;
        }
      } else {
        if (!silenceTimer) {
          silenceTimer = setTimeout(() => {
            stopListening();
          }, SILENCE_DURATION);
        }
      }
      animationFrameId = requestAnimationFrame(loop);
    };
    loop();
  };

  // --- 4. API PROCESSING ---
  const processAudio = async (audioBlob: Blob) => {
    setStatus("thinking");
    const formData = new FormData();
    formData.append("audio", audioBlob);
    formData.append("history", JSON.stringify(history));
    formData.append("context", resumeText || "");

    try {
      const res = await fetch("/api/chat", { method: "POST", body: formData });
      const data = await res.json();
      if (data.error) throw new Error(data.error);

      setHistory((prev) => [
        ...prev,
        { role: "user", content: data.userText },
        { role: "assistant", content: data.aiText },
      ]);

      setStatus("speaking");
      const audio = new Audio(data.audio);
      audio.onended = () => {
        if (isCallActiveRef.current) startListening();
      };
      audio.play();
    } catch (err: any) {
      setErrorMsg(err.message);
      setStatus("idle");
    }
  };

  const toggleCall = () => {
    if (isCallActive) {
      setIsCallActive(false);
      stopListening();
      if (streamRef.current)
        streamRef.current.getTracks().forEach((track) => track.stop());
      setStatus("idle");
    } else {
      setIsCallActive(true);
      setTimeout(() => startListening(), 100);
    }
  };

  // --- NEW: GENERATE REPORT ---
  const handleEndInterview = async () => {
    setIsCallActive(false);
    stopListening();
    if (streamRef.current)
      streamRef.current.getTracks().forEach((track) => track.stop());

    setStatus("generating_report");

    try {
      const res = await fetch("/api/report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ history, resume: resumeText }),
      });
      const data = await res.json();
      setReport(data.report);
      setStatus("idle");
    } catch (err) {
      console.error(err);
      setErrorMsg("Failed to generate report");
      setStatus("idle");
    }
  };

  // --- VIEW: REPORT CARD ---
  if (report) {
    return (
      <div className="min-h-screen bg-black text-white p-8 flex flex-col items-center">
        <div className="max-w-2xl w-full space-y-8">
          <div className="text-center">
            <h1 className="text-3xl font-bold bg-gradient-to-r from-blue-400 to-purple-500 bg-clip-text text-transparent mb-2">
              Interview Report
            </h1>
            <p className="text-gray-400">Here is how you performed.</p>
          </div>

          {/* Score Cards */}
          <div className="grid grid-cols-3 gap-4">
            {[
              {
                label: "Technical",
                score: report.technical_score,
                color: "text-blue-400",
              },
              {
                label: "Communication",
                score: report.communication_score,
                color: "text-purple-400",
              },
              {
                label: "Overall",
                score: report.overall_score,
                color: "text-green-400",
              },
            ].map((item, i) => (
              <div
                key={i}
                className="bg-gray-900 border border-gray-800 p-6 rounded-2xl text-center"
              >
                <div className={`text-4xl font-bold mb-2 ${item.color}`}>
                  {item.score}/10
                </div>
                <div className="text-sm text-gray-500 uppercase tracking-wider">
                  {item.label}
                </div>
              </div>
            ))}
          </div>

          {/* Decision Badge */}
          <div className="flex justify-center">
            <div
              className={`px-6 py-2 rounded-full font-bold text-lg border ${
                report.hiring_decision.includes("No")
                  ? "bg-red-900/30 border-red-800 text-red-400"
                  : "bg-green-900/30 border-green-800 text-green-400"
              }`}
            >
              {report.hiring_decision.toUpperCase()}
            </div>
          </div>

          {/* Summary */}
          <div className="bg-gray-900 border border-gray-800 p-6 rounded-2xl">
            <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
              <FileText className="w-5 h-5 text-blue-400" /> Summary
            </h3>
            <p className="text-gray-300 leading-relaxed">{report.summary}</p>
          </div>

          {/* Pros & Cons */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-gray-900 border border-gray-800 p-6 rounded-2xl">
              <h3 className="text-lg font-bold mb-4 text-green-400 flex items-center gap-2">
                <CheckCircle className="w-5 h-5" /> Strengths
              </h3>
              <ul className="space-y-2">
                {report.strengths.map((s: string, i: number) => (
                  <li key={i} className="flex gap-2 text-gray-300 text-sm">
                    <span className="text-green-500">•</span> {s}
                  </li>
                ))}
              </ul>
            </div>
            <div className="bg-gray-900 border border-gray-800 p-6 rounded-2xl">
              <h3 className="text-lg font-bold mb-4 text-red-400 flex items-center gap-2">
                <XCircle className="w-5 h-5" /> Improvements
              </h3>
              <ul className="space-y-2">
                {report.weaknesses.map((w: string, i: number) => (
                  <li key={i} className="flex gap-2 text-gray-300 text-sm">
                    <span className="text-red-500">•</span> {w}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <button
            onClick={() => window.location.reload()}
            className="w-full py-4 bg-gray-800 hover:bg-gray-700 rounded-xl font-bold transition-colors"
          >
            Start New Interview
          </button>
        </div>
      </div>
    );
  }

  // --- VIEW: INTERVIEW MODE ---
  return (
    <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-gray-900 rounded-3xl p-6 border border-gray-800 shadow-2xl relative overflow-hidden flex flex-col items-center min-h-[500px]">
        <h1 className="text-2xl font-bold bg-gradient-to-r from-blue-400 to-purple-500 bg-clip-text text-transparent mb-6">
          AI Recruiter
        </h1>

        {!resumeText ? (
          <div className="flex flex-col items-center justify-center flex-1 w-full">
            <div className="w-16 h-16 bg-blue-900/30 rounded-full flex items-center justify-center mb-4">
              <Upload className="w-8 h-8 text-blue-400" />
            </div>
            <p className="text-gray-300 mb-6">Upload Resume (PDF)</p>
            <input
              type="file"
              accept=".pdf"
              onChange={handleUpload}
              className="text-sm text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-full file:bg-blue-600 file:text-white"
            />
          </div>
        ) : (
          <div className="flex flex-col items-center w-full flex-1 gap-6">
            <div className="relative flex items-center justify-center mt-4">
              {status === "listening" && (
                <div
                  className="absolute rounded-full bg-green-500/20 transition-all duration-75"
                  style={{
                    width: `${120 + volume}px`,
                    height: `${120 + volume}px`,
                  }}
                />
              )}
              <div
                className={`z-10 w-32 h-32 rounded-full flex items-center justify-center transition-colors duration-500 ${status === "speaking" ? "bg-purple-600 shadow-lg shadow-purple-500/50" : status === "listening" ? "bg-green-600" : status === "thinking" ? "bg-yellow-500 animate-pulse" : "bg-gray-800"}`}
              >
                <Bot className="w-16 h-16 text-white" />
              </div>
            </div>

            <div className="text-center space-y-2">
              <p className="text-xl font-mono uppercase tracking-widest text-blue-400">
                {status === "generating_report" ? "GRADING..." : status}
              </p>
              {status === "listening" && (
                <p
                  className={`text-xs ${volume > SILENCE_THRESHOLD ? "text-green-400 font-bold" : "text-gray-500"}`}
                >
                  {volume > SILENCE_THRESHOLD
                    ? "● Voice Detected"
                    : "Listening..."}
                </p>
              )}
              {errorMsg && (
                <div className="text-red-400 text-sm bg-red-900/20 px-3 py-1 rounded">
                  {errorMsg}
                </div>
              )}
            </div>

            {/* CONTROLS */}
            <div className="flex items-center gap-4">
              <button
                onClick={toggleCall}
                className={`p-6 rounded-full transition-all transform hover:scale-105 shadow-xl ${isCallActive ? "bg-red-500 hover:bg-red-600" : "bg-green-500 hover:bg-green-600"}`}
              >
                {isCallActive ? (
                  <PhoneOff className="w-8 h-8 text-white" />
                ) : (
                  <Mic className="w-8 h-8 text-white" />
                )}
              </button>

              {/* END INTERVIEW BUTTON */}
              {history.length > 2 && (
                <button
                  onClick={handleEndInterview}
                  className="px-6 py-4 bg-gray-800 hover:bg-gray-700 rounded-full font-bold text-sm border border-gray-700 transition-all"
                >
                  End & Report
                </button>
              )}
            </div>

            <div className="w-full bg-gray-950/50 rounded-xl p-4 h-64 overflow-y-auto scrollbar-thin scrollbar-thumb-gray-700 border border-gray-800 flex flex-col gap-3">
              {history.length === 0 ? (
                <div className="h-full flex items-center justify-center text-gray-600 text-sm italic">
                  Conversation will appear here...
                </div>
              ) : (
                <>
                  {history.map((msg, i) => (
                    <div
                      key={i}
                      className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm shadow-md ${msg.role === "user" ? "bg-blue-600 text-white rounded-br-none" : "bg-gray-800 text-gray-200 rounded-bl-none border border-gray-700"}`}
                      >
                        {msg.content}
                      </div>
                    </div>
                  ))}
                  <div
                    ref={(el) => el?.scrollIntoView({ behavior: "smooth" })}
                  />
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
