"use client";

import { useEffect, useRef, useState } from "react";

interface Ball {
  id: string;
  seq: number;
  innings: number;
  over: number;
  ballInOver: number;
  runs: number;
  extras: number;
  isLegal: boolean;
  isWicket: boolean;
  batter: string;
  bowler: string;
  commentary?: string | null;
}

interface Scoreboard {
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
}

interface LeaderboardRow {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictionsScored: number;
}

interface ChatMsg {
  id: string;
  text: string;
  createdAt: string;
  user?: { name: string };
}

type Tab = "feed" | "predict" | "leaderboard" | "chat" | "ask";

const MATCH_ID = "demo";

export default function HomePage() {
  const [tab, setTab] = useState<Tab>("feed");
  const [connected, setConnected] = useState(false);
  const [balls, setBalls] = useState<Ball[]>([]);
  const [scoreboard, setScoreboard] = useState<Scoreboard>({
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overs: "0.0",
    runRate: 0,
  });

  // Predictions state
  const [predStatus, setPredStatus] = useState<string>("");
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);

  // Chat state
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatError, setChatError] = useState("");

  // Ask the match state
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [asking, setAsking] = useState(false);

  const lastSeqRef = useRef<number>(0);
  const seenSeqsRef = useRef<Set<number>>(new Set());
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Connect to /ws with replay + auto-reconnect
  useEffect(() => {
    let unmounted = false;

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      const wsUrl = `${protocol}://${window.location.host}/ws?matchId=${MATCH_ID}&since=${lastSeqRef.current}`;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => setConnected(true);

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);

          if (data.type === "ball" && data.ball) {
            const incoming: Ball = data.ball;
            if (!seenSeqsRef.current.has(incoming.seq)) {
              seenSeqsRef.current.add(incoming.seq);
              lastSeqRef.current = Math.max(lastSeqRef.current, incoming.seq);
              setBalls((prev) => [incoming, ...prev].slice(0, 100));
            }
            if (data.scoreboard) {
              setScoreboard(data.scoreboard);
            }
          }

          if (data.type === "commentary" && data.ballId && data.commentary) {
            setBalls((prev) =>
              prev.map((b) =>
                b.id === data.ballId ? { ...b, commentary: data.commentary } : b
              )
            );
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (!unmounted) {
          reconnectTimerRef.current = setTimeout(connect, 2000);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, []);

  // Load leaderboard when tab opens
  useEffect(() => {
    if (tab === "leaderboard") {
      fetch(`/api/matches/${MATCH_ID}/leaderboard`)
        .then((r) => r.json())
        .then((d) => setLeaderboard(d.leaderboard ?? []))
        .catch(() => {});
    }
    if (tab === "chat") {
      fetch(`/api/matches/${MATCH_ID}/chat`)
        .then((r) => r.json())
        .then((d) => setMessages(d.messages ?? []))
        .catch(() => {});
    }
  }, [tab]);

  const currentOver = Math.floor(scoreboard.legalBalls / 6);
  const nextOver = currentOver + 1;

  async function submitPrediction(bucket: "0-5" | "6-10" | "11+") {
    setPredStatus("Submitting...");
    const res = await fetch(`/api/matches/${MATCH_ID}/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ innings: 1, over: nextOver, bucket }),
    });
    const data = await res.json();
    if (res.ok) {
      setPredStatus(`Locked in: ${bucket} runs for Over ${nextOver}`);
    } else {
      setPredStatus(data.error ?? "Could not submit prediction");
    }
  }

  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!chatInput.trim()) return;
    setChatError("");

    const res = await fetch(`/api/matches/${MATCH_ID}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: chatInput }),
    });
    const data = await res.json();

    if (!res.ok) {
      setChatError(data.error ?? "Failed to send message");
      return;
    }

    setMessages((prev) => [...prev, data.message]);
    setChatInput("");
  }

  async function askMatch(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setAsking(true);
    setAnswer("");

    try {
      const res = await fetch(`/api/matches/${MATCH_ID}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      const data = await res.json();
      setAnswer(data.answer ?? data.error ?? "No response");
    } finally {
      setAsking(false);
    }
  }

  return (
    <main className="min-h-screen bg-neutral-950 text-neutral-100 pb-12">
      <div className="mx-auto max-w-md px-4 pt-5 space-y-4">
        {/* Header & Connection Status */}
        <header className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold tracking-tight">Krikbuzz Live</h1>
            <p className="text-xs text-neutral-400">IND vs AUS · Match #{MATCH_ID}</p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              connected
                ? "bg-emerald-500/15 text-emerald-400"
                : "bg-amber-500/15 text-amber-400"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                connected ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
              }`}
            />
            {connected ? "LIVE" : "Reconnecting..."}
          </span>
        </header>

        {/* Scoreboard Card */}
        <section
          aria-label="Live Scoreboard"
          className="rounded-2xl border border-neutral-800 bg-neutral-900 p-5"
        >
          <div className="flex items-baseline justify-between">
            <div className="text-4xl font-extrabold tabular-nums">
              {scoreboard.runs}/{scoreboard.wickets}
            </div>
            <div className="text-right text-sm text-neutral-300">
              <div className="font-semibold">Overs {scoreboard.overs}</div>
              <div className="text-xs text-neutral-400">
                CRR {scoreboard.runRate.toFixed(2)}
              </div>
            </div>
          </div>
        </section>

        {/* Tabs */}
        <nav
          aria-label="Match sections"
          className="grid grid-cols-5 gap-1 rounded-xl bg-neutral-900 p-1 text-xs font-medium"
        >
          {(
            [
              ["feed", "Feed"],
              ["predict", "Predict"],
              ["leaderboard", "Ranks"],
              ["chat", "Chat"],
              ["ask", "Ask AI"],
            ] as [Tab, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`rounded-lg py-2 transition ${
                tab === key
                  ? "bg-neutral-100 text-neutral-950 font-semibold"
                  : "text-neutral-400 hover:text-neutral-200"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Tab 1: Live Ball-by-Ball Feed */}
        {tab === "feed" && (
          <section className="space-y-2">
            {balls.length === 0 ? (
              <p className="rounded-xl border border-neutral-800 bg-neutral-900 p-4 text-center text-sm text-neutral-400">
                Waiting for the next delivery...
              </p>
            ) : (
              balls.map((b) => {
                const badge = b.isWicket
                  ? "W"
                  : !b.isLegal
                  ? "WD"
                  : `${b.runs}`;
                const badgeColor = b.isWicket
                  ? "bg-red-500 text-white"
                  : b.runs === 6
                  ? "bg-purple-500 text-white"
                  : b.runs === 4
                  ? "bg-blue-500 text-white"
                  : "bg-neutral-800 text-neutral-200";

                return (
                  <div
                    key={b.id}
                    className="rounded-xl border border-neutral-800 bg-neutral-900 p-3 flex gap-3"
                  >
                    <div
                      className={`h-9 w-9 shrink-0 rounded-full flex items-center justify-center text-xs font-bold ${badgeColor}`}
                    >
                      {badge}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between text-xs text-neutral-400">
                        <span>
                          Over {b.over}.{b.ballInOver} · #{b.seq}
                        </span>
                        <span>
                          {b.bowler} to {b.batter}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-neutral-100">
                        {b.commentary ??
                          (b.isWicket
                            ? `${b.batter} is OUT!`
                            : !b.isLegal
                            ? `Wide ball, ${b.extras} extra.`
                            : `${b.runs} run${b.runs === 1 ? "" : "s"}.`)}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </section>
        )}

        {/* Tab 2: Predictions */}
        {tab === "predict" && (
          <section className="rounded-2xl border border-neutral-800 bg-neutral-900 p-4 space-y-3">
            <div>
              <h2 className="text-sm font-semibold">
                Predict Runs in Over {nextOver}
              </h2>
              <p className="text-xs text-neutral-400">
                10 pts exact · 3 pts adjacent · Locked when over starts
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(["0-5", "6-10", "11+"] as const).map((bucket) => (
                <button
                  key={bucket}
                  onClick={() => submitPrediction(bucket)}
                  className="rounded-xl border border-neutral-700 bg-neutral-800 py-3 text-sm font-semibold hover:bg-neutral-700 active:scale-95 transition"
                >
                  {bucket}
                </button>
              ))}
            </div>
            {predStatus && (
              <p className="text-xs text-emerald-400">{predStatus}</p>
            )}
          </section>
        )}

        {/* Tab 3: Leaderboard */}
        {tab === "leaderboard" && (
          <section className="rounded-2xl border border-neutral-800 bg-neutral-900 p-4 space-y-2">
            <h2 className="text-sm font-semibold">Leaderboard</h2>
            {leaderboard.length === 0 ? (
              <p className="text-xs text-neutral-400">
                No scored predictions yet. Predict the next over!
              </p>
            ) : (
              leaderboard.map((row) => (
                <div
                  key={row.userId}
                  className="flex items-center justify-between rounded-lg bg-neutral-800/60 px-3 py-2 text-sm"
                >
                  <span>
                    #{row.rank} {row.name}
                  </span>
                  <span className="font-bold text-emerald-400">
                    {row.points} pts
                  </span>
                </div>
              ))
            )}
          </section>
        )}

        {/* Tab 4: Fan Chat */}
        {tab === "chat" && (
          <section className="rounded-2xl border border-neutral-800 bg-neutral-900 p-4 space-y-3">
            <div className="h-64 overflow-y-auto space-y-2 pr-1">
              {messages.length === 0 ? (
                <p className="text-xs text-neutral-400">
                  No messages yet. Say hi!
                </p>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className="rounded-lg bg-neutral-800 px-3 py-2 text-sm">
                    <span className="text-xs font-semibold text-neutral-400 mr-2">
                      {m.user?.name ?? "Fan"}:
                    </span>
                    {m.text}
                  </div>
                ))
              )}
            </div>
            {chatError && (
              <p className="text-xs text-red-400">{chatError}</p>
            )}
            <form onSubmit={sendChat} className="flex gap-2">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Type a message..."
                className="flex-1 rounded-xl bg-neutral-800 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-neutral-500"
              />
              <button
                type="submit"
                className="rounded-xl bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-950"
              >
                Send
              </button>
            </form>
          </section>
        )}

        {/* Tab 5: Ask the Match */}
        {tab === "ask" && (
          <section className="rounded-2xl border border-neutral-800 bg-neutral-900 p-4 space-y-3">
            <h2 className="text-sm font-semibold">Ask the Match</h2>
            <form onSubmit={askMatch} className="flex gap-2">
              <input
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Who is the top scorer?"
                className="flex-1 rounded-xl bg-neutral-800 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-neutral-500"
              />
              <button
                type="submit"
                disabled={asking}
                className="rounded-xl bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-950 disabled:opacity-50"
              >
                {asking ? "..." : "Ask"}
              </button>
            </form>
            {answer && (
              <div className="rounded-xl bg-neutral-800 p-3 text-sm text-neutral-100">
                {answer}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}