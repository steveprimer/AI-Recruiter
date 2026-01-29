import { NextRequest, NextResponse } from "next/server";
import Groq from "groq-sdk";

const PDFParser = require("pdf2json");

// Initialize Groq
const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file") as File;

    if (!file) {
      return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // 1. Extract Text from PDF
    const text = await new Promise<string>((resolve, reject) => {
      const parser = new PDFParser(null, 1);
      parser.on("pdfParser_dataError", (errData: any) => reject(errData.parserError));
      parser.on("pdfParser_dataReady", (pdfData: any) => resolve(parser.getRawTextContent()));
      parser.parseBuffer(buffer);
    });

    // 2. Send Text to Groq for Extraction
    const completion = await groq.chat.completions.create({
      messages: [
        {
          role: "system",
          content: `You are an expert technical recruiter. 
          Extract the following details from the resume text below in strictly valid JSON format:
          {
            "name": "Candidate Name",
            "skills": ["Skill1", "Skill2", "Skill3"],
            "project": "A brief 1-sentence summary of their most impressive project"
          }
          Do not include any other text, just the JSON.`
        },
        {
          role: "user",
          content: text.slice(0, 8000) // Limit text to fit context window
        }
      ],
      model: "llama-3.3-70b-versatile",
      response_format: { type: "json_object" }, // Force JSON mode
    });

    // 3. Parse the AI Response
    const aiResponse = JSON.parse(completion.choices[0].message.content || "{}");

    return NextResponse.json({ 
      success: true, 
      data: aiResponse 
    });

  } catch (error) {
    console.error("Processing Error:", error);
    return NextResponse.json(
      { error: "Failed to process resume" }, 
      { status: 500 }
    );
  }
}