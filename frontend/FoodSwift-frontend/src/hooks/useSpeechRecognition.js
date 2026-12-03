
import { useEffect, useRef, useState } from "react";

export const SPEECH_LANGUAGES = [
    { label: "English (India)", value: "en-IN" },
    { label: "Telugu", value: "te-IN" },
    { label: "Hindi", value: "hi-IN" },
    { label: "Tamil", value: "ta-IN" },
    { label: "Kannada", value: "kn-IN" },
    { label: "Malayalam", value: "ml-IN" },
    { label: "Bengali", value: "bn-IN" },
    { label: "Marathi", value: "mr-IN" },
];

export default function useSpeechRecognition() {
    const recognitionRef = useRef(null);

    const [language, setLanguage] = useState("en-IN");
    const [transcript, setTranscript] = useState("");
    const [interimTranscript, setInterimTranscript] = useState("");
    const [isListening, setIsListening] = useState(false);
    const [error, setError] = useState("");

    const SpeechRecognition =
        typeof window !== "undefined"
            ? window.SpeechRecognition || window.webkitSpeechRecognition
            : null;

    const isSupported = Boolean(SpeechRecognition);

    function startListening() {
        if (!isSupported) {
            setError("Voice search is not supported in this browser. Try Google Chrome.");
            return;
        }

        if (recognitionRef.current) {
            recognitionRef.current.abort();
            recognitionRef.current = null;
        }

        setTranscript("");
        setInterimTranscript("");
        setError("");

        const recognition = new SpeechRecognition();

        recognition.lang = language;
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;

        recognition.onstart = () => {
            setIsListening(true);
            setError("");
        };

        recognition.onresult = (event) => {
            let finalText = "";
            let temporaryText = "";

            for (let i = event.resultIndex; i < event.results.length; i++) {
                const result = event.results[i];
                const text = result[0].transcript;

                if (result.isFinal) {
                    finalText += text;
                } else {
                    temporaryText += text;
                }
            }

            if (finalText) {
                setTranscript((previous) =>
                    `${previous} ${finalText}`.trim()
                );
            }

            setInterimTranscript(temporaryText);
        };

        recognition.onerror = (event) => {
            const messages = {
                "not-allowed": "Microphone permission was denied. Please allow microphone access.",
                "no-speech": "No speech detected. Please try speaking again.",
                "audio-capture": "No microphone was found on your device.",
                "network": "Speech recognition network error. Please try again.",
                "service-not-allowed": "Speech recognition service is unavailable.",
            };

            if (event.error !== "aborted") {
                setError(
                    messages[event.error] ||
                    "Voice search failed. Please try again."
                );
            }

            setIsListening(false);
        };

        recognition.onend = () => {
            setIsListening(false);
            setInterimTranscript("");
            recognitionRef.current = null;
        };

        recognitionRef.current = recognition;

        try {
            recognition.start();
        } catch (startError) {
            setIsListening(false);
            setError("Unable to start voice search. Please try again.");
            recognitionRef.current = null;
        }
    }

    function stopListening() {
        if (recognitionRef.current) {
            recognitionRef.current.stop();
        }

        setIsListening(false);
    }

    useEffect(() => {
        return () => {
            if (recognitionRef.current) {
                recognitionRef.current.abort();
                recognitionRef.current = null;
            }
        };
    }, []);

    return {
        language,
        setLanguage,
        transcript,
        interimTranscript,
        isListening,
        isSupported,
        error,
        startListening,
        stopListening,
    };
}
