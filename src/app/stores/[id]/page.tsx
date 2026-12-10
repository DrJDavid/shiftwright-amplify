import type { Metadata } from "next";
import { Workspace } from "@/components/workspace/Workspace";

// /stores/<id>: the workspace for one store. The data loads in the browser from
// GET /api/stores/<id>/latest as the signed-in user, so row-level security decides what it sees.

export const metadata: Metadata = { title: "Store · Shiftwright" };

export default async function StorePage(props: PageProps<"/stores/[id]">) {
  const { id } = await props.params;
  return <Workspace key={id} storeId={id} />;
}
