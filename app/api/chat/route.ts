import { NextRequest, NextResponse } from "next/server";
import Groq from "groq-sdk";
import { createClient } from "@deepgram/sdk";

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const deepgram = createClient(process.env.DEEPGRAM_API_KEY!);

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const audioFile = formData.get("audio") as File;
    const history = JSON.parse(formData.get("history") as string || "[]");
    const context = formData.get("context") as string || "";

    if (!audioFile) {
      return NextResponse.json({ error: "No audio provided" }, { status: 400 });
    }

    // 1. LISTEN: Convert Audio to Text (Deepgram)
    const audioBuffer = Buffer.from(await audioFile.arrayBuffer());
    const { result } = await deepgram.listen.prerecorded.transcribeFile(
      audioBuffer,
      {
        model: "nova-2",
        smart_format: true,
      }
    );
    
    if (!result) {
      return NextResponse.json({ error: "Transcription failed" }, { status: 400 });
    }

    const userText = result.results?.channels[0].alternatives[0].transcript;

    if (!userText) {
      return NextResponse.json({ error: "Could not hear you" }, { status: 400 });
    }

    // 2. THINK: Ask AI (Groq)
    // We add the Resume Context to the system prompt if it's the first turn
    const systemMessage = {
      role: "system",
      content: `You are a strict technical interviewer. The candidate's resume summary is: ${context}. 
      Keep your responses short (1-2 sentences). Ask one tough technical question at a time based on their skills.`
    };

    const messages = [systemMessage, ...history, { role: "user", content: userText }];
    
    const completion = await groq.chat.completions.create({
      messages: messages as any,
      model: "llama-3.3-70b-versatile",
    });

    const aiResponse = completion.choices[0].message.content || "Let's move on.";

    // 3. SPEAK: Convert AI Text to Audio (Deepgram)
    const audioResponse = await deepgram.speak.request(
      { text: aiResponse },
      {
        model: "aura-helios-en", // A deep, professional male voice
        encoding: "linear16",
        container: "wav"
      }
    );

    // Convert the audio stream to a base64 string to send to frontend
    const stream = await audioResponse.getStream();
    if (!stream) throw new Error("Audio generation failed");
    
    const reader = stream.getReader();
    const chunks = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    const audioBufferOut = Buffer.concat(chunks);
    const audioBase64 = audioBufferOut.toString("base64");

    // Return everything to the frontend
    return NextResponse.json({
      userText,
      aiText: aiResponse,
      audio: `data:audio/wav;base64,${audioBase64}`
    });

  } catch (error) {
    console.error("Chat Error:", error);
    return NextResponse.json({ error: "Conversation failed" }, { status: 500 });
  }
}