import { create } from "zustand";
import type { AnalysisResult, AnalyzeOptions } from "@/lib/vision/types";

interface SessionState {
  imageDataUrl?: string;
  fileName?: string;
  options: AnalyzeOptions;
  result?: AnalysisResult;
  setImage: (dataUrl: string, fileName: string) => void;
  setOptions: (patch: Partial<AnalyzeOptions>) => void;
  setResult: (result: AnalysisResult) => void;
  clear: () => void;
}

export const useSession = create<SessionState>((set) => ({
  options: { purpose: "event", logoPreference: "subtle", saveImage: false },
  setImage: (imageDataUrl, fileName) => set({ imageDataUrl, fileName }),
  setOptions: (patch) => set((s) => ({ options: { ...s.options, ...patch } })),
  setResult: (result) => set({ result }),
  clear: () => set({ imageDataUrl: undefined, fileName: undefined, result: undefined }),
}));
