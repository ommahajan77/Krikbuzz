import { createServer } from "http";
import next from "next";
import { WebSocketServer, WebSocket } from "ws";
import prisma from "./src/lib/prisma";
import { scoreOverPredictions } from "./src/lib/predictions";
import { generateBallCommentary } from "./src/lib/ai";

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT ?? 3000);
const app = next({ dev });
const handle = app.getRequestHandler();

const matchClients = new Map<string, Set<WebSocket>>();

function broadcast(matchId: string, payload: unknown) {
  const clients = matchClients.get(matchId);
  if (!clients) return;
  const msg = JSON.stringify(payload);
  for (const client of clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

const batters = ["V. Kohli", "R. Sharma", "S. Gill", "H. Pandya", "R. Jadeja"];
const bowlers = ["M. Starc", "P. Cummins", "J. Hazlewood", "A. Zampa"];

let isSimulating = false;

async function simulateBall(matchId: string) {
  if (isSimulating) return;
  isSimulating = true;

  try {
    const outcomePool = [0, 0, 1, 1, 1, 2, 2, 4, 6, "W", "WD"];
    const pick = outcomePool[Math.floor(Math.random() * outcomePool.length)];

    const isWide = pick === "WD";
    const isWicket = pick === "W";
    const runs = typeof pick === "number" ? pick : 0;
    const extras = isWide ? 1 : 0;
    const isLegal = !isWide;

    const result = await prisma.$transaction(
      async (tx) => {
        const match = await tx.match.findUnique({ where: { id: matchId } });
        if (!match) return null;

        const lastBall = await tx.ball.findFirst({
          where: { matchId },
          orderBy: { seq: "desc" },
        });

        const nextSeq = (lastBall?.seq ?? 0) + 1;
        const newLegalBalls = match.legalBalls + (isLegal ? 1 : 0);
        const over = Math.floor(match.legalBalls / 6);
        const ballInOver = (match.legalBalls % 6) + (isLegal ? 1 : 0);

        const shouldReset =
          newLegalBalls >= 120 || match.wickets + (isWicket ? 1 : 0) >= 10;

        const ball = await tx.ball.create({
          data: {
            matchId,
            seq: nextSeq,
            innings: match.currentInnings,
            over,
            ballInOver,
            runs,
            extras,
            isLegal,
            isWicket,
            batter: batters[Math.floor(Math.random() * batters.length)],
            bowler: bowlers[Math.floor(Math.random() * bowlers.length)],
          },
        });

        const updatedMatch = await tx.match.update({
          where: { id: matchId },
          data: shouldReset
            ? {
                currentInnings: 1,
                currentOver: 0,
                totalRuns: 0,
                wickets: 0,
                legalBalls: 0,
              }
            : {
                currentOver: Math.floor(newLegalBalls / 6),
                totalRuns: match.totalRuns + runs + extras,
                wickets: match.wickets + (isWicket ? 1 : 0),
                legalBalls: newLegalBalls,
              },
        });

        return { ball, match: updatedMatch };
      },
      { maxWait: 10000, timeout: 15000 }
    );

    if (result) {
      broadcast(matchId, {
        type: "ball",
        seq: result.ball.seq,
        ball: result.ball,
        scoreboard: {
          runs: result.match.totalRuns,
          wickets: result.match.wickets,
          legalBalls: result.match.legalBalls,
          overs: `${Math.floor(result.match.legalBalls / 6)}.${result.match.legalBalls % 6}`,
          runRate:
            result.match.legalBalls > 0
              ? Number(
                  ((result.match.totalRuns * 6) / result.match.legalBalls).toFixed(2)
                )
              : 0,
        },
      });

      const completedOver =
        result.ball.isLegal &&
        result.match.legalBalls > 0 &&
        result.match.legalBalls % 6 === 0;

      if (completedOver) {
        await scoreOverPredictions(matchId, result.ball.innings, result.ball.over);
      }

      generateBallCommentary(result.ball)
        .then(async (commentary) => {
          await prisma.ball.update({
            where: { id: result.ball.id },
            data: { commentary },
          });
          broadcast(matchId, {
            type: "commentary",
            seq: result.ball.seq,
            ballId: result.ball.id,
            commentary,
          });
        })
        .catch((err) => console.error("commentary error:", err));
    }
  } catch (err) {
    console.error("simulateBall error:", err);
  } finally {
    isSimulating = false;
  }
}

app.prepare().then(() => {
  const upgradeHandler = app.getUpgradeHandler();

  const server = createServer((req, res) => {
    handle(req, res);
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req, socket, head) => {
    const reqUrl = new URL(
      req.url ?? "/",
      `http://${req.headers.host ?? `localhost:${port}`}`
    );

    if (reqUrl.pathname === "/ws") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    } else {
      upgradeHandler(req, socket, head);
    }
  });

  wss.on("connection", async (ws, req) => {
    const reqUrl = new URL(
      req.url ?? "/",
      `http://${req.headers.host ?? `localhost:${port}`}`
    );
    const matchId = reqUrl.searchParams.get("matchId") ?? "demo";
    const since = Number(reqUrl.searchParams.get("since") ?? 0) || 0;

    if (!matchClients.has(matchId)) {
      matchClients.set(matchId, new Set());
    }
    matchClients.get(matchId)!.add(ws);

    try {
      const missed = await prisma.ball.findMany({
        where: { matchId, seq: { gt: since } },
        orderBy: { seq: "asc" },
      });

      for (const ball of missed) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "ball", seq: ball.seq, ball, replayed: true }));
        }
      }
    } catch (err) {
      console.error("WS replay error:", err);
    }

    ws.on("close", () => {
      matchClients.get(matchId)?.delete(ws);
    });
  });

  setInterval(() => {
    simulateBall("demo");
  }, 3000);

  server.listen(port, () => {
    console.log(`> Krikbuzz Live ready on http://localhost:${port}`);
    console.log(`> WebSocket ready on ws://localhost:${port}/ws?matchId=demo&since=0`);
  });
});