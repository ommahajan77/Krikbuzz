"use client";

import Link from "next/link";
import {
  SignInButton,
  SignUpButton,
  UserButton,
  useAuth,
} from "@clerk/nextjs";
import {
  Activity,
  ArrowRight,
  Bot,
  MessageSquare,
  Target,
  Zap,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function LandingPage() {
  const { isLoaded, isSignedIn } = useAuth();

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-20 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5">
          <Link href="/" className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-400">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-none tracking-tight text-white">
                Krikbuzz Live
              </h1>
              <p className="mt-0.5 text-xs text-zinc-400">
                Real-Time Match Centre
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-2.5">
            {isLoaded && !isSignedIn && (
              <>
                <SignInButton mode="modal">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-zinc-200 hover:bg-zinc-800 hover:text-white"
                  >
                    Sign in
                  </Button>
                </SignInButton>
                <SignUpButton mode="modal">
                  <Button
                    size="sm"
                    className="bg-emerald-500 font-semibold text-zinc-950 hover:bg-emerald-400"
                  >
                    Sign up
                  </Button>
                </SignUpButton>
              </>
            )}
            {isLoaded && isSignedIn && <UserButton />}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1 mx-auto flex w-full max-w-6xl flex-col justify-center px-4 py-16">
        <div className="mx-auto max-w-2xl text-center space-y-6">
          <Badge
            variant="outline"
            className="gap-1.5 border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-emerald-400"
          >
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            Match Live Now · IND vs AUS
          </Badge>

          <h2 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
            Every ball, live in under a second.
          </h2>

          <p className="text-base leading-relaxed text-zinc-400 sm:text-lg">
            Follow ball-by-ball WebSocket commentary, predict the next over,
            climb the live leaderboard, chat with fans, and ask our AI match
            assistant anything about the game.
          </p>

        <div className="flex flex-col items-center justify-center gap-3 pt-2 sm:flex-row">
            <Button
              render={<Link href="/live" />}
              nativeButton={false}
              size="lg"
              className="w-full bg-emerald-500 font-semibold text-zinc-950 hover:bg-emerald-400 sm:w-auto"
            >
              Open Live Scoring
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>

            {isLoaded && !isSignedIn && (
              <SignInButton mode="modal">
                <Button
                  variant="outline"
                  size="lg"
                  className="w-full border-zinc-700 bg-zinc-900 text-zinc-100 hover:bg-zinc-800 hover:text-white sm:w-auto"
                >
                  Sign in to Predict & Chat
                </Button>
              </SignInButton>
            )}
          </div>
        </div>

        {/* Feature Cards */}
        <div className="mt-16 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100">
            <CardHeader className="pb-2">
              <Zap className="mb-2 h-5 w-5 text-emerald-400" />
              <CardTitle className="text-sm font-semibold text-zinc-100">
                Sub-Second Live Feed
              </CardTitle>
            </CardHeader>
            <CardContent>
              <CardDescription className="text-xs leading-relaxed text-zinc-400">
                Persistent WebSockets with automatic replay so you never miss a
                ball after reconnecting.
              </CardDescription>
            </CardContent>
          </Card>

          <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100">
            <CardHeader className="pb-2">
              <Target className="mb-2 h-5 w-5 text-sky-400" />
              <CardTitle className="text-sm font-semibold text-zinc-100">
                Over Predictions
              </CardTitle>
            </CardHeader>
            <CardContent>
              <CardDescription className="text-xs leading-relaxed text-zinc-400">
                Pick 0-5, 6-10, or 11+ runs before each over starts and compete
                on the live leaderboard.
              </CardDescription>
            </CardContent>
          </Card>

          <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100">
            <CardHeader className="pb-2">
              <MessageSquare className="mb-2 h-5 w-5 text-amber-400" />
              <CardTitle className="text-sm font-semibold text-zinc-100">
                Moderated Fan Chat
              </CardTitle>
            </CardHeader>
            <CardContent>
              <CardDescription className="text-xs leading-relaxed text-zinc-400">
                Rate-limited, AI-moderated live chat to react to every wicket
                and boundary in real time.
              </CardDescription>
            </CardContent>
          </Card>

          <Card className="border-zinc-800 bg-zinc-900/70 text-zinc-100">
            <CardHeader className="pb-2">
              <Bot className="mb-2 h-5 w-5 text-rose-400" />
              <CardTitle className="text-sm font-semibold text-zinc-100">
                Ask the Match AI
              </CardTitle>
            </CardHeader>
            <CardContent>
              <CardDescription className="text-xs leading-relaxed text-zinc-400">
                Ask about top scorers, wickets, or run rates—grounded strictly
                in live match data.
              </CardDescription>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}