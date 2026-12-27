"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { SignInButton, UserButton, useAuth } from "@clerk/nextjs";
import {
  Activity,
  Bot,
  MessageSquare,
  Send,
  Sparkles,
  Target,
  Trophy,
} from "lucide-react";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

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

type Tab = "predict" | "leaderboard" | "chat" | "ask";

const MATCH_ID = "demo";
const TOTAL_INNINGS_BALLS = 120;

function computeScoreboard(balls: Ball[]): Scoreboard {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;

  for (const b of balls) {
    runs += (b.runs ?? 0) + (b.extras ?? 0);
    if (b.isWicket) wickets += 1;
    if (b.isLegal) legalBalls += 1;
  }

  const completedOvers = Math.floor(legalBalls / 6);
  const remBalls = legalBalls % 6;
  const overs = `${completedOvers}.${remBalls}`;
  const runRate = legalBalls > 0 ? (runs / legalBalls) * 6 : 0;

  return { runs, wickets, legalBalls, overs, runRate };
}

function getBallBadge(b: Ball) {
  if (b.isWicket) {
    return {
      label: "W",
      className:
        "bg-rose-500/20 text-rose-400 border-rose-500/30 hover:bg-rose-500/20",
    };
  }
  if (!b.isLegal) {
    return {
      label: "WD",
      className:
        "bg-amber-500/20 text-amber-400 border-amber-500/30 hover:bg-amber-500/20",
    };
  }
  if (b.runs === 6) {
    return {
      label: "6",
      className:
        "bg-emerald-500/20 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20",
    };
  }
  if (b.runs === 4) {
    return {
      label: "4",
      className:
        "bg-sky-500/20 text-sky-400 border-sky-500/30 hover:bg-sky-500/20",
    };
  }
  return {
    label: `${b.runs}`,
    className: "bg-zinc-800 text-zinc-200 border-zinc-700 hover:bg-zinc-800",
  };
}

export default function LiveMatchPage() {
  const { isLoaded, isSignedIn } = useAuth();
  const [tab, setTab] = useState<Tab>("predict");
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
  const [predIsError, setPredIsError] = useState(false);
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
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchBalls = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/matches/${MATCH_ID}/balls?since=${lastSeqRef.current}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;

      const data = await res.json();
      const incomingBalls: Ball[] = Array.isArray(data.balls) ? data.balls : [];

      setConnected(true);

      if (incomingBalls.length === 0) return;

      setBalls((prev) => {
        const newlyAdded: Ball[] = [];
        for (const incoming of incomingBalls) {
          if (!seenSeqsRef.current.has(incoming.seq)) {
            seenSeqsRef.current.add(incoming.seq);
            lastSeqRef.current = Math.max(lastSeqRef.current, incoming.seq);
            newlyAdded.push(incoming);
          }
        }
        if (newlyAdded.length === 0) return prev;

        // Prepend newest first, keep last 100
        const merged = [...newlyAdded.reverse(), ...prev].slice(0, 100);
        setScoreboard(computeScoreboard(merged));
        return merged;
      });
    } catch {
      // keep retrying on next poll tick
    }
  }, []);

  // Connect to /ws with replay + auto-reconnect + REST polling fallback (for Vercel)
  useEffect(() => {
    let unmounted = false;

    const startPolling = () => {
      if (unmounted || pollIntervalRef.current) return;
      fetchBalls();
      pollIntervalRef.current = setInterval(fetchBalls, 2500);
    };

    const stopPolling = () => {
      if (pollIntervalRef.current) {
        clearInterval(pollIntervalRef.current);
        pollIntervalRef.current = null;
      }
    };

    // Load existing balls from Postgres immediately
    fetchBalls();

    const connect = () => {
      if (unmounted) return;
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      const wsUrl = `${protocol}://${window.location.host}/ws?matchId=${MATCH_ID}&since=${lastSeqRef.current}`;

      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          stopPolling();
          setConnected(true);
        };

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
                  b.id === data.ballId
                    ? { ...b, commentary: data.commentary }
                    : b
                )
              );
            }
          } catch {
            // ignore malformed messages
          }
        };

        ws.onclose = () => {
          if (!unmounted) {
            startPolling();
            reconnectTimerRef.current = setTimeout(connect, 5000);
          }
        };

        ws.onerror = () => {
          startPolling();
          ws.close();
        };
      } catch {
        startPolling();
      }
    };

    connect();

    return () => {
      unmounted = true;
      stopPolling();
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [fetchBalls]);

  // Load leaderboard / chat when tab opens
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
  const inningsProgress = Math.min(
    100,
    (scoreboard.legalBalls / TOTAL_INNINGS_BALLS) * 100
  );
  const recentBalls = balls.slice(0, 6).reverse();

  async function submitPrediction(bucket: "0-5" | "6-10" | "11+") {
    setPredStatus("Submitting...");
    setPredIsError(false);
    const res = await fetch(`/api/matches/${MATCH_ID}/predictions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ innings: 1, over: nextOver, bucket }),
    });
    const data = await res.json();
    if (res.ok) {
      setPredStatus(`Locked in: ${bucket} runs for Over ${nextOver}`);
      setPredIsError(false);
    } else {
      setPredStatus(data.error ?? "Could not submit prediction");
      setPredIsError(true);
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
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Top Sticky Navbar */}
      <header className="sticky top-0 z-20 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <Link href="/" className="flex items-center gap-3 hover:opacity-90 transition">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-none tracking-tight text-white">
                Krikbuzz Live
              </h1>
              <p className="mt-0.5 text-xs text-zinc-400">
                IND vs AUS · Match #{MATCH_ID}
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-3">
            <Badge
              variant="outline"
              className={
                connected
                  ? "gap-1.5 border-emerald-500/30 bg-emerald-500/15 text-emerald-400"
                  : "gap-1.5 border-amber-500/30 bg-amber-500/15 text-amber-400"
              }
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  connected ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                }`}
              />
              {connected ? "LIVE" : "Reconnecting"}
            </Badge>

            {isLoaded && !isSignedIn && (
              <SignInButton mode="modal">
                <Button
                  size="sm"
                  className="bg-emerald-500 font-semibold text-zinc-950 hover:bg-emerald-400"
                >
                  Sign in
                </Button>
              </SignInButton>
            )}
            {isLoaded && isSignedIn && <UserButton />}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6">
        {/* Hero Scoreboard */}
        <Card className="border-zinc-800 bg-zinc-900/80 text-zinc-100">
          <CardContent className="p-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="space-y-1">
                <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
                  1st Innings · IND Batting
                </p>
                <div className="flex items-baseline gap-3">
                  <span className="text-5xl font-extrabold tracking-tight tabular-nums text-white">
                    {scoreboard.runs}/{scoreboard.wickets}
                  </span>
                  <span className="text-lg font-medium tabular-nums text-zinc-400">
                    ({scoreboard.overs} ov)
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 px-4 py-2 text-center">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-400">
                    Run Rate
                  </p>
                  <p className="text-lg font-bold tabular-nums text-emerald-400">
                    {scoreboard.runRate.toFixed(2)}
                  </p>
                </div>

                {recentBalls.length > 0 && (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2">
                    <p className="mb-1 text-[10px] uppercase tracking-wider text-zinc-400">
                      Recent Balls
                    </p>
                    <div className="flex items-center gap-1.5">
                      {recentBalls.map((b) => {
                        const style = getBallBadge(b);
                        return (
                          <Badge
                            key={b.id}
                            variant="outline"
                            className={`h-6 w-6 justify-center p-0 text-[11px] font-bold ${style.className}`}
                          >
                            {style.label}
                          </Badge>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="mt-5 space-y-1.5">
              <div className="flex justify-between text-xs tabular-nums text-zinc-400">
                <span>Innings Progress</span>
                <span>
                  {scoreboard.legalBalls} / {TOTAL_INNINGS_BALLS} balls
                </span>
              </div>
              <Progress
                value={inningsProgress}
                className="h-2 bg-zinc-800 [&>div]:bg-emerald-500"
              />
            </div>
          </CardContent>
        </Card>

        {/* Main 2-Column Layout */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Live Ball-by-Ball Feed */}
          <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100 lg:col-span-8">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-semibold text-zinc-100">
                    Ball-by-Ball Feed
                  </CardTitle>
                  <CardDescription className="text-zinc-400">
                    Real-time deliveries with AI commentary
                  </CardDescription>
                </div>
                <Badge
                  variant="outline"
                  className="border-zinc-700 bg-zinc-800/80 tabular-nums text-zinc-200"
                >
                  {balls.length} balls
                </Badge>
              </div>
            </CardHeader>
            <Separator className="bg-zinc-800" />
            <CardContent className="p-0">
              <ScrollArea className="h-[540px] p-4">
                {balls.length === 0 ? (
                  <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-zinc-800 text-sm text-zinc-400">
                    Waiting for the next delivery...
                  </div>
                ) : (
                  <div className="space-y-3">
                    {balls.map((b) => {
                      const badge = getBallBadge(b);
                      return (
                        <div
                          key={b.id}
                          className="flex gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-3.5 transition hover:border-zinc-700"
                        >
                          <Badge
                            variant="outline"
                            className={`h-10 w-10 shrink-0 justify-center rounded-full text-xs font-bold ${badge.className}`}
                          >
                            {badge.label}
                          </Badge>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                              <span className="font-medium tabular-nums text-zinc-200">
                                Over {b.over}.{b.ballInOver}
                                <span className="ml-2 text-zinc-500">
                                  #{b.seq}
                                </span>
                              </span>
                              <span>
                                {b.bowler} to {b.batter}
                              </span>
                            </div>
                            <p className="text-sm leading-relaxed text-zinc-100">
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
                    })}
                  </div>
                )}
              </ScrollArea>
            </CardContent>
          </Card>

          {/* Right: Interactive Tabs Panel */}
          <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100 lg:sticky lg:top-20 lg:col-span-4 lg:self-start">
            <Tabs
              value={tab}
              onValueChange={(v) => setTab(v as Tab)}
              className="w-full"
            >
              <CardHeader className="pb-3">
                <TabsList className="grid w-full grid-cols-4 border border-zinc-800 bg-zinc-950/90 p-1">
                  <TabsTrigger
                    value="predict"
                    className="gap-1 text-xs text-zinc-400 data-[state=active]:bg-zinc-800 data-[state=active]:text-white"
                  >
                    <Target className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline lg:hidden xl:inline">
                      Predict
                    </span>
                  </TabsTrigger>
                  <TabsTrigger
                    value="leaderboard"
                    className="gap-1 text-xs text-zinc-400 data-[state=active]:bg-zinc-800 data-[state=active]:text-white"
                  >
                    <Trophy className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline lg:hidden xl:inline">
                      Ranks
                    </span>
                  </TabsTrigger>
                  <TabsTrigger
                    value="chat"
                    className="gap-1 text-xs text-zinc-400 data-[state=active]:bg-zinc-800 data-[state=active]:text-white"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline lg:hidden xl:inline">
                      Chat
                    </span>
                  </TabsTrigger>
                  <TabsTrigger
                    value="ask"
                    className="gap-1 text-xs text-zinc-400 data-[state=active]:bg-zinc-800 data-[state=active]:text-white"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline lg:hidden xl:inline">
                      AI
                    </span>
                  </TabsTrigger>
                </TabsList>
              </CardHeader>

              <Separator className="bg-zinc-800" />

              <CardContent className="pt-4">
                {/* Predict Tab */}
                <TabsContent value="predict" className="mt-0 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Predict Runs in Over {nextOver}
                    </h3>
                    <p className="mt-1 text-xs text-zinc-400">
                      10 pts exact · 3 pts adjacent · Locks when over starts
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(["0-5", "6-10", "11+"] as const).map((bucket) => (
                      <Button
                        key={bucket}
                        variant="outline"
                        onClick={() => submitPrediction(bucket)}
                        className="h-14 border-zinc-700 bg-zinc-950/80 text-sm font-bold text-zinc-100 hover:border-emerald-500/60 hover:bg-emerald-500/15 hover:text-emerald-400"
                      >
                        {bucket}
                      </Button>
                    ))}
                  </div>
                  {predStatus && (
                    <div
                      className={`rounded-lg border px-3 py-2 text-xs ${
                        predIsError
                          ? "border-rose-500/30 bg-rose-500/10 text-rose-400"
                          : "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                      }`}
                    >
                      {predStatus}
                    </div>
                  )}
                </TabsContent>

                {/* Leaderboard Tab */}
                <TabsContent value="leaderboard" className="mt-0 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Top Predictors
                    </h3>
                    <Badge
                      variant="outline"
                      className="border-zinc-700 text-zinc-300"
                    >
                      Live
                    </Badge>
                  </div>
                  {leaderboard.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-400">
                      No scored predictions yet. Predict the next over!
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow className="border-zinc-800 hover:bg-transparent">
                          <TableHead className="w-12 text-zinc-400">#</TableHead>
                          <TableHead className="text-zinc-400">Player</TableHead>
                          <TableHead className="text-right text-zinc-400">
                            Pts
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {leaderboard.map((row) => (
                          <TableRow
                            key={row.userId}
                            className="border-zinc-800/80"
                          >
                            <TableCell className="font-medium tabular-nums text-zinc-300">
                              {row.rank}
                            </TableCell>
                            <TableCell className="max-w-[140px] truncate text-zinc-100">
                              {row.name}
                            </TableCell>
                            <TableCell className="text-right font-bold tabular-nums text-emerald-400">
                              {row.points}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </TabsContent>

                {/* Chat Tab */}
                <TabsContent value="chat" className="mt-0 space-y-3">
                  <ScrollArea className="h-72 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
                    {messages.length === 0 ? (
                      <p className="py-10 text-center text-xs text-zinc-400">
                        No messages yet. Say hi!
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {messages.map((m) => {
                          const author = m.user?.name ?? "Fan";
                          return (
                            <div key={m.id} className="flex items-start gap-2.5">
                              <Avatar className="h-7 w-7 border border-zinc-800">
                                <AvatarFallback className="bg-zinc-800 text-[10px] font-semibold text-zinc-200">
                                  {author.slice(0, 2).toUpperCase()}
                                </AvatarFallback>
                              </Avatar>
                              <div className="min-w-0 flex-1 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-sm">
                                <p className="text-[11px] font-semibold text-zinc-400">
                                  {author}
                                </p>
                                <p className="break-words text-zinc-100">
                                  {m.text}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </ScrollArea>
                  {chatError && (
                    <p className="text-xs text-rose-400">{chatError}</p>
                  )}
                  <form onSubmit={sendChat} className="flex gap-2">
                    <Input
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Type a message..."
                      className="border-zinc-800 bg-zinc-950 text-zinc-100 placeholder:text-zinc-500"
                    />
                    <Button
                      type="submit"
                      size="icon"
                      className="shrink-0 bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
                    >
                      <Send className="h-4 w-4" />
                    </Button>
                  </form>
                </TabsContent>

                {/* Ask AI Tab */}
                <TabsContent value="ask" className="mt-0 space-y-3">
                  <div className="flex items-center gap-2">
                    <Bot className="h-4 w-4 text-emerald-400" />
                    <h3 className="text-sm font-semibold text-zinc-100">
                      Ask the Match
                    </h3>
                  </div>
                  <form onSubmit={askMatch} className="flex gap-2">
                    <Input
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="Who is the top scorer?"
                      className="border-zinc-800 bg-zinc-950 text-zinc-100 placeholder:text-zinc-500"
                    />
                    <Button
                      type="submit"
                      disabled={asking}
                      className="shrink-0 bg-emerald-500 font-semibold text-zinc-950 hover:bg-emerald-400"
                    >
                      {asking ? "..." : "Ask"}
                    </Button>
                  </form>
                  {answer && (
                    <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3.5 text-sm leading-relaxed text-zinc-100">
                      {answer}
                    </div>
                  )}
                </TabsContent>
              </CardContent>
            </Tabs>
          </Card>
        </div>
      </main>
    </div>
  );
}