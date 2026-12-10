import type { Metadata } from "next";
import { SetupFlow } from "@/components/onboarding/SetupFlow";

export const metadata: Metadata = { title: "Set up a store · Shiftwright" };

export default function SetupPage() {
  return <SetupFlow />;
}
