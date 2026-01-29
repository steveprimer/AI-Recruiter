import { NextRequest, NextResponse } from "next/server";
import Groq from "groq-sdk";

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

export async function POST(req: NextRequest) {
  try {
    const { history, resume } = await req.json();

    const systemPrompt = `
      You are a Senior Technical Recruiter. Analyze the following interview transcript and the candidate's resume context.
      
      Resume Context: ${resume.slice(0, 1000)}...
      
      Output a strict JSON object with this format (no markdown, just JSON):
      {
        "technical_score": 0-10,
        "communication_score": 0-10,
        "overall_score": 0-10,
        "summary": "2 sentence summary of performance.",
        "strengths": ["Strength 1", "Strength 2"],
        "weaknesses": ["Weakness 1", "Weakness 2"],
        "hiring_decision": "Hire" or "No Hire" or "Strong Hire"
      }
    `;

    const completion = await groq.chat.completions.create({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: JSON.stringify(history) }
      ],
      model: "llama-3.3-70b-versatile",
      response_format: { type: "json_object" }
    });

    const report = JSON.parse(completion.choices[0].message.content || "{}");
    return NextResponse.json({ success: true, report });

  } catch (error) {
    console.error("Report Error:", error);
    return NextResponse.json({ error: "Failed to generate report" }, { status: 500 });
  }
}