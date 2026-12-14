"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { ControlPlaneNav } from "@/components/control-plane-nav";

interface ApprovalDetail {
  id: string;
  actionRequestId: string;
  agentId: string;
  agentName?: string;
  agentSlug?: string;
  toolSlug: string;
  actionName: string;
  actionSummary: string;
  payloadHash: string;
  policyId: string | null;
  policyVersionId: string | null;
  riskScore: number | null;
  riskLevel: string | null;
  status: string;
  effectiveStatus: string;
  reason: string;
  decidedByName?: string | null;
  decisionNote: string | null;
  decisionEvidenceHash: string | null;
  decidedAt: string | null;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
  actionStatus?: string;
  executionStatus?: string | null;
}

export default function ApprovalDetailPage() {
  const params = useParams<{ approvalId: string }>();
  const approvalId = params.approvalId;

  const [approval, setApproval] = useState<ApprovalDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [confirmMode, setConfirmMode] = useState<"approve" | "reject" | null>(null);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [advisoryLoading, setAdvisoryLoading] = useState(false);
  const [advisory, setAdvisory] = useState<{
    status: "AVAILABLE" | "UNAVAILABLE";
    unavailableReason?: string;
    unavailableMessage?: string;
    explanation: {
      summary: string;
      decisionExplanation: string;
      riskInterpretation: string;
      recommendedActions: string[];
      confidence: string;
      limitations: string[];
    } | null;
  } | null>(null);

  async function requestAdvisoryExplanation() {
    setAdvisoryLoading(true);
    try {
      const res = await fetch("/api/v1/explanations", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          targetType: "APPROVAL",
          targetId: approvalId,
          optInAiExplanation: true,
        }),
      });
      const data = (await res.json()) as { advisory?: typeof advisory };
      if (res.ok && data.advisory) {
        setAdvisory(data.advisory);
      }
    } finally {
      setAdvisoryLoading(false);
    }
  }

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/approvals/${encodeURIComponent(approvalId)}`);
      const data = (await res.json()) as {
        approval?: ApprovalDetail;
        error?: { message: string };
      };
      if (!res.ok) {
        setError(data.error?.message ?? "Unable to load approval request");
        return;
      }
      setApproval(data.approval ?? null);
    } catch {
      setError("Network error while loading approval detail");
    } finally {
      setLoading(false);
    }
  }, [approvalId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  async function submitDecision(mode: "approve" | "reject") {
    setSubmitting(true);
    setError(null);
    setActionMessage(null);
    try {
      const endpoint = `/api/v1/approvals/${encodeURIComponent(approvalId)}/${mode}`;
      const body = mode === "approve" ? (note.trim() ? { note } : {}) : { reason: note };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { error?: { message: string } };
      if (!res.ok) {
        setError(data.error?.message ?? `Failed to ${mode} request`);
        return;
      }
      setConfirmMode(null);
      setNote("");
      setActionMessage(
        mode === "approve"
          ? "Approval recorded. The action is now eligible for execution through the Action Gateway (not yet executed)."
          : "Rejection recorded. Execution of this action is permanently blocked."
      );
      await loadDetail();
    } catch {
      setError("Network error while recording decision");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100">
      <ControlPlaneNav />
      <main className="mx-auto max-w-4xl px-6 py-10">
        <Link href="/approvals" className="font-mono text-xs text-mint-400 hover:underline">
          ← Back to Approval Center
        </Link>

        {loading && <p className="mt-6 font-mono text-xs text-zinc-400">Loading detail...</p>}

        {error && (
          <div
            role="alert"
            className="mt-6 rounded border border-crimson-400/40 bg-crimson-400/10 p-4 text-sm text-crimson-400"
          >
            {error}
          </div>
        )}

        {actionMessage && (
          <div className="mt-6 rounded border border-mint-500/40 bg-mint-500/10 p-4 text-sm text-mint-400">
            {actionMessage}
          </div>
        )}

        {approval && (
          <div className="mt-6 space-y-6">
            <section className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="font-mono text-xs text-zinc-400">APPROVAL ID: {approval.id}</p>
                  <h1 className="mt-1 text-xl font-semibold text-zinc-50">
                    {approval.actionSummary || `${approval.toolSlug}.${approval.actionName}`}
                  </h1>
                  <p className="mt-2 text-sm text-zinc-400">{approval.reason}</p>
                </div>
                <div className="flex flex-col items-end gap-2 font-mono text-xs">
                  <span className="rounded border border-obsidian-700 bg-obsidian-950 px-2.5 py-1 text-zinc-200">
                    APPROVAL STATE: {approval.effectiveStatus}
                  </span>
                  <span className="rounded border border-obsidian-700 bg-obsidian-950 px-2.5 py-1 text-zinc-300">
                    EXECUTION STATE: {approval.executionStatus ?? "NOT_EXECUTED"}
                  </span>
                </div>
              </div>

              <dl className="mt-6 grid gap-4 border-t border-obsidian-700 pt-6 font-mono text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-zinc-500">AGENT</dt>
                  <dd className="mt-1 text-zinc-200">
                    {approval.agentName ?? approval.agentId} ({approval.agentSlug})
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">TOOL &amp; ACTION</dt>
                  <dd className="mt-1 text-zinc-200">
                    {approval.toolSlug} / {approval.actionName}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-zinc-500">CANONICAL PAYLOAD SHA-256</dt>
                  <dd className="mt-1 break-all text-mint-400">{approval.payloadHash}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">POLICY / VERSION</dt>
                  <dd className="mt-1 text-zinc-200">
                    {approval.policyId ?? "N/A"} / {approval.policyVersionId ?? "N/A"}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">RISK ASSESSMENT</dt>
                  <dd className="mt-1 text-zinc-200">
                    {approval.riskScore !== null
                      ? `${approval.riskScore}/100 (${approval.riskLevel})`
                      : "N/A"}
                  </dd>
                </div>
                <div>
                  <dt className="text-zinc-500">REQUESTED AT</dt>
                  <dd className="mt-1 text-zinc-200">{approval.createdAt}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">EXPIRES AT</dt>
                  <dd className="mt-1 text-zinc-200">{approval.expiresAt}</dd>
                </div>
                {approval.decidedAt && (
                  <div className="sm:col-span-2">
                    <dt className="text-zinc-500">DECISION RECORD</dt>
                    <dd className="mt-1 text-zinc-200">
                      Decided by {approval.decidedByName ?? "Operator"} at {approval.decidedAt}
                      {approval.decisionNote ? ` — "${approval.decisionNote}"` : ""}
                    </dd>
                  </div>
                )}
              </dl>
            </section>

            <section className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-100">
                    Advisory AI Explanation (Gemini)
                  </h2>
                  <p className="mt-1 font-mono text-[11px] text-zinc-400">
                    ADVISORY ONLY — CANNOT APPROVE, REJECT, OR ALTER POLICY / RISK SCORES
                  </p>
                </div>
                <button
                  type="button"
                  disabled={advisoryLoading}
                  onClick={() => void requestAdvisoryExplanation()}
                  className="rounded border border-obsidian-700 bg-obsidian-950 px-3 py-1.5 font-mono text-xs text-zinc-200 hover:border-mint-500 disabled:opacity-50"
                >
                  {advisoryLoading ? "Analyzing..." : "Generate Advisory Explanation"}
                </button>
              </div>

              {advisory && advisory.status === "UNAVAILABLE" && (
                <div className="mt-4 rounded border border-obsidian-700 bg-obsidian-950 p-4 font-mono text-xs text-zinc-400">
                  EXPLANATION UNAVAILABLE ({advisory.unavailableReason}):{" "}
                  {advisory.unavailableMessage}
                </div>
              )}

              {advisory && advisory.status === "AVAILABLE" && advisory.explanation && (
                <div className="mt-4 space-y-3 rounded border border-obsidian-700 bg-obsidian-950 p-4 text-xs text-zinc-300">
                  <p className="font-semibold text-zinc-100">{advisory.explanation.summary}</p>
                  <p>{advisory.explanation.decisionExplanation}</p>
                  <p className="text-zinc-400">{advisory.explanation.riskInterpretation}</p>
                  <p className="font-mono text-[11px] text-zinc-500">
                    CONFIDENCE: {advisory.explanation.confidence} | ADVISORY ONLY
                  </p>
                </div>
              )}
            </section>

            {approval.effectiveStatus === "PENDING" && (
              <section className="rounded-lg border border-obsidian-700 bg-obsidian-900 p-6">
                <h2 className="text-sm font-semibold text-zinc-100">Human Authorization Decision</h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Approving authorizes the Action Gateway to execute this exact payload hash once
                  before expiry. It does not directly invoke the tool from this browser action.
                </p>

                {confirmMode === null ? (
                  <div className="mt-4 flex gap-3">
                    <button
                      type="button"
                      onClick={() => setConfirmMode("approve")}
                      className="rounded bg-mint-500 px-4 py-2 text-xs font-semibold text-obsidian-950 hover:bg-mint-400"
                    >
                      Approve Action
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmMode("reject")}
                      className="rounded border border-crimson-400/50 bg-crimson-400/10 px-4 py-2 text-xs font-semibold text-crimson-400 hover:bg-crimson-400/20"
                    >
                      Reject Action
                    </button>
                  </div>
                ) : (
                  <div className="mt-4 space-y-3 rounded border border-obsidian-700 bg-obsidian-950 p-4">
                    <p className="font-mono text-xs text-zinc-200">
                      CONFIRM {confirmMode.toUpperCase()} — BINDING TO HASH{" "}
                      {approval.payloadHash.slice(0, 16)}...
                    </p>
                    <textarea
                      rows={2}
                      placeholder={
                        confirmMode === "reject"
                          ? "Rejection reason (required, min 3 chars)..."
                          : "Optional approval note..."
                      }
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="w-full rounded border border-obsidian-700 bg-obsidian-900 p-2 font-mono text-xs text-zinc-100 focus:border-mint-500 focus:outline-none"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={submitting || (confirmMode === "reject" && note.trim().length < 3)}
                        onClick={() => void submitDecision(confirmMode)}
                        className="rounded bg-mint-500 px-3 py-1.5 text-xs font-semibold text-obsidian-950 disabled:opacity-50"
                      >
                        {submitting ? "Recording..." : `Confirm ${confirmMode}`}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmMode(null);
                          setNote("");
                        }}
                        className="rounded border border-obsidian-700 px-3 py-1.5 text-xs text-zinc-300"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
