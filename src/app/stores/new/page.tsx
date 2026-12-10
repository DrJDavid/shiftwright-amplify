import type { Metadata } from "next";
import { NewStore } from "@/components/onboarding/NewStore";

export const metadata: Metadata = { title: "Add a store · Shiftwright" };

export default function NewStorePage() {
  return <NewStore />;
}
