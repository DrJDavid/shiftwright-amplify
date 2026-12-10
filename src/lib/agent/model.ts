import "server-only";

import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

// Claude on Amazon Bedrock through Amplify's scoped bedrock integration: it sets BEDROCK_REGION and,
// pinned to one inference profile, BEDROCK_MODEL_ID. AI_MODEL_ID is the fallback for local runs.
// Read at request time so the app builds and serves pages without the integration.

export class ModelNotConnected extends Error {}

let cached: { key: string; model: ReturnType<ReturnType<typeof createAmazonBedrock>> } | undefined;

export function assistantModel() {
  const region = process.env.BEDROCK_REGION;
  const id = process.env.BEDROCK_MODEL_ID ?? process.env.AI_MODEL_ID;
  if (!region || !id) throw new ModelNotConnected("BEDROCK_REGION and BEDROCK_MODEL_ID (or AI_MODEL_ID) are not set.");
  const key = `${region}/${id}`;
  if (cached?.key !== key) {
    const bedrock = createAmazonBedrock({ region, credentialProvider: fromNodeProviderChain() });
    cached = { key, model: bedrock(id) };
  }
  return cached.model;
}
