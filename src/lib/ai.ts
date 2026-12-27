const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

const MODELS = [
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-flash-lite-latest",
  "gemini-flash-latest",
];

// Per-model cooldown timestamps (ms) so one 429/503 doesn't block all models
const modelBlockedUntil = new Map<string, number>();

async function callGemini(
  prompt: string,
  systemInstruction: string
): Promise<string | null> {
  if (!GEMINI_API_KEY) return null;

  for (const model of MODELS) {
    const blockedUntil = modelBlockedUntil.get(model) ?? 0;
    if (Date.now() < blockedUntil) continue;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

    try {
      const res = await fetch(`${url}?key=${GEMINI_API_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemInstruction }] },
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 1000 },
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const text =
          data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? null;
        if (text) return text;
      }

      const errText = await res.text();
      console.error(`Gemini API error (${model}):`, res.status, errText);

      // Put only this model on cooldown, then immediately try the next one
      if (res.status === 429) {
        modelBlockedUntil.set(model, Date.now() + 60_000);
      } else if (res.status === 503) {
        modelBlockedUntil.set(model, Date.now() + 15_000);
      }
    } catch (err) {
      console.error(`Gemini fetch failed (${model}):`, err);
    }
  }

  return null;
}

// 1. Moderation: returns true if message is abusive
const BLOCKED_WORDS = [
  "idiot",
  "stupid",
  "hate",
  "abuse",
  "kill",
  "trash",
  "scam",
];

export async function isAbusiveMessage(text: string): Promise<boolean> {
  const lower = text.toLowerCase();
  if (BLOCKED_WORDS.some((w) => lower.includes(w))) return true;

  const verdict = await callGemini(
    `Message: "${text}"`,
    'You are a strict chat moderator for a live cricket app. Reply ONLY with "BLOCK" if the message contains hate speech, harassment, slurs, or abuse. Otherwise reply ONLY with "ALLOW".'
  );

  return verdict?.toUpperCase().includes("BLOCK") ?? false;
}

// 2. One-line ball commentary (grounded in ball data only)
export async function generateBallCommentary(ball: {
  over: number;
  ballInOver: number;
  batter: string;
  bowler: string;
  runs: number;
  extras: number;
  isLegal: boolean;
  isWicket: boolean;
}): Promise<string> {
  const fallback = ball.isWicket
    ? `${ball.bowler} strikes! ${ball.batter} is OUT.`
    : !ball.isLegal
    ? `Wide ball from ${ball.bowler}, ${ball.extras} extra run.`
    : ball.runs === 6
    ? `Massive SIX from ${ball.batter} off ${ball.bowler}!`
    : ball.runs === 4
    ? `Crisp FOUR by ${ball.batter} off ${ball.bowler}.`
    : `${ball.batter} takes ${ball.runs} run${
        ball.runs === 1 ? "" : "s"
      } off ${ball.bowler}.`;

  // Save Gemini quota for wickets and boundaries only
  if (!ball.isWicket && ball.runs < 4) {
    return fallback;
  }

  const text = await callGemini(
    `Ball data: ${JSON.stringify(ball)}`,
    "Write exactly one exciting cricket commentary sentence using ONLY the provided ball data. Do not invent field positions, speeds, or previous match history."
  );

  return text ?? fallback;
}

// 3. Strict grounded Q&A ("Ask the match")
export async function answerMatchQuestion(
  question: string,
  matchContext: unknown
): Promise<string> {
  if (!GEMINI_API_KEY) {
    return "AI API key is missing. Add GEMINI_API_KEY to your .env file to enable live answers.";
  }

  const contextStr =
    typeof matchContext === "string"
      ? matchContext
      : JSON.stringify(matchContext, null, 2);

  const systemInstruction = `You are Krikbuzz AI, a live match stats assistant.
- Answer ONLY using the LIVE MATCH DATA provided below.
- Never invent, estimate, or assume any number, player, or event not present in the data.
- If the data does not contain enough information to answer the question, reply: "I do not have enough data from this match to answer that."
- Keep answers concise (1-3 sentences).`;

  const prompt = `LIVE MATCH DATA:\n${contextStr}\n\nUSER QUESTION:\n${question}`;

  const answer = await callGemini(prompt, systemInstruction);
  return (
    answer ??
    "Sorry, I couldn't get a response from Gemini right now. Check the server logs for details."
  );
}