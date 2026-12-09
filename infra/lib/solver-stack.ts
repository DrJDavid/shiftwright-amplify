import * as path from "node:path";
import { CfnOutput, Duration, RemovalPolicy, Stack, StackProps } from "aws-cdk-lib";
import * as lambda from "aws-cdk-lib/aws-lambda";
import * as logs from "aws-cdk-lib/aws-logs";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3n from "aws-cdk-lib/aws-s3-notifications";
import { Construct } from "constructs";

/**
 * The solver: a job bucket and the Lambda that runs CP-SAT on whatever lands in it.
 *
 * The web app (Amplify) never calls the Lambda. Its server code writes
 * jobs/<user>/<job>/request.json through Amplify's scoped S3 integration, S3 starts the Lambda,
 * and the Lambda writes status.json and result.json beside the request. So the app needs only
 * read/write on this one bucket, and the environment stays in scoped role-permissions mode.
 */
export class SolverStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    const bucket = new s3.Bucket(this, "Jobs", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      // Jobs are scratch: the finished schedule is saved in Postgres by the web app.
      lifecycleRules: [{ prefix: "jobs/", expiration: Duration.days(7) }],
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const solver = new lambda.Function(this, "Solver", {
      description: "Shiftwright CP-SAT schedule engine: runs jobs written to the job bucket",
      runtime: lambda.Runtime.PYTHON_3_12,
      architecture: lambda.Architecture.ARM_64,
      // Built by solver/scripts/build_lambda.sh (npm run bundle): Linux arm64 wheels + solver/src.
      code: lambda.Code.fromAsset(path.join(__dirname, "..", "..", "solver", "build", "lambda")),
      handler: "shiftwright_solver.handler.lambda_handler",
      // CP-SAT uses every core it gets; Lambda gives ~2 vCPUs at 3008 MB.
      memorySize: 3008,
      // Lambda's maximum. A build runs until the week stops improving, 10 min by default
      // (solver/src/shiftwright_solver/jobs.py SOLVE_MAX_S); a job may ask for more, and the
      // handler passes the engine what's left minus 15 s. Billing is for time used, not this limit.
      timeout: Duration.minutes(15),
      // Every failure is already written to result.json; a retry would only run the same build again.
      retryAttempts: 0,
      logGroup: new logs.LogGroup(this, "SolverLogs", {
        retention: logs.RetentionDays.ONE_MONTH,
        removalPolicy: RemovalPolicy.DESTROY,
      }),
    });

    // Read the request, write status and result: nothing outside jobs/.
    bucket.grantRead(solver, "jobs/*");
    bucket.grantPut(solver, "jobs/*");

    // Only request.json starts a run, so the Lambda's own writes never trigger it again.
    bucket.addEventNotification(s3.EventType.OBJECT_CREATED, new s3n.LambdaDestination(solver), {
      prefix: "jobs/",
      suffix: "/request.json",
    });

    new CfnOutput(this, "BucketName", { value: bucket.bucketName });
    new CfnOutput(this, "SolverFunctionName", { value: solver.functionName });
  }
}
