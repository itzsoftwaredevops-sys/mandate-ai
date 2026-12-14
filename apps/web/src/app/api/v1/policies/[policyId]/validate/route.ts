import { NextRequest, NextResponse } from "next/server";
import { ValidatePolicyRequestSchema } from "@mandate/shared-types";
import {
  getPolicyService,
  handleApiError,
  parseOptionalJsonBody,
  requireHumanSession,
} from "@/lib/api-helpers";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ policyId: string }> }
) {
  try {
    const actor = await requireHumanSession(request);
    const { policyId } = await context.params;
    const service = getPolicyService();

    // Verify policy belongs to actor's organization (prevents cross-tenant enumeration)
    const { versions } = await service.getPolicy(actor, policyId);

    const rawBody = (await parseOptionalJsonBody(request)) as Record<string, unknown>;
    const documentToValidate =
      rawBody && "document" in rawBody
        ? ValidatePolicyRequestSchema.parse(rawBody).document
        : versions[0]?.documentJson;

    const validation = service.validatePolicy(documentToValidate);
    return NextResponse.json(
      {
        policyId,
        valid: validation.valid,
        errors: validation.errors,
        ...(validation.valid ? { document: validation.document } : {}),
      },
      { status: validation.valid ? 200 : 422 }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
