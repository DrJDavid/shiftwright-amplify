import { App } from "aws-cdk-lib";
import { SolverStack } from "../lib/solver-stack";

const app = new App();

// Same account and Region as the Amplify app (us-east-2), taken from the AWS profile in use.
new SolverStack(app, "ShiftwrightSolver", {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION ?? "us-east-2" },
  description: "Shiftwright solver Lambda and job bucket",
  tags: { app: "shiftwright" },
});
