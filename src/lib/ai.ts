const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_URL =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent";

async function callGemini(prompt: string, systemInstruction: string): Promise<string | null> {
  if (!GEMINI_API_KEY) return null;

  const res = await fetch(`${GEMINI_URL}?key=${GEMINI_API_KEY}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemInstruction }] },
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 150 },
    }),
  });

  if (!res.ok) return null;
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? null;
}

// 1. Moderation: returns true if message is abusive
const BLOCKED_WORDS = ["idiot", "stupid", "hate", "abuse", "kill", "trash", "scam"];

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
    : `${ball.batter} takes ${ball.runs} run${ball.runs === 1 ? "" : "s"} off ${ball.bowler}.`;

  const text = await callGemini(
    `Ball data: ${JSON.stringify(ball)}`,
    "Write exactly one exciting cricket commentary sentence using ONLY the provided ball data. Do not invent field positions, speeds, or previous match history."
  );

  return text ?? fallback;
}

// 3. Grounded Q&A ("Ask the match")
export async function answerMatchQuestion(
  question: string,
  statsJson: Record<string, unknown>
): Promise<string> {
  const text = await callGemini(
    `Match Stats JSON:\n${JSON.stringify(statsJson, null, 2)}\n\nQuestion: ${question}`,
    "You are Krikbuzz Live assistant. Answer using ONLY the numbers and names in the Match Stats JSON. Never invent or guess any statistic. If the data cannot answer the question, reply: 'I do not have enough data from this match to answer that.'"
  );

  return text ?? "I do not have enough data from this match to answer that.";
}