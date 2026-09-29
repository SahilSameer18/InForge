/**
 * Utility: Mailbox Mutation Dry-Run Impact Calculator (dryRunCalculator.js)
 *
 * Responsibilities:
 * - Deterministically calculates exact Gmail label additions and removals before dispatching mutations.
 * - Enforces Rule 1/Rule 2 invariants by isolating DENY/vetoed proposals from executable operations.
 * - Computes aggregate impact metrics for the Clean Center DryRunModal.
 */

/**
 * Calculates label diffs and execution eligibility for a set of proposals.
 *
 * @param {Array<Object>} proposals - List of ActionProposal objects with email context
 * @returns {Object} Calculated dry-run impact summary
 */
export function calculateDryRunDiff(proposals = []) {
  if (!Array.isArray(proposals) || proposals.length === 0) {
    return {
      totalSelected: 0,
      executableCount: 0,
      vetoedCount: 0,
      labelsToAddSummary: {},
      labelsToRemoveSummary: {},
      items: [],
      hasVetoedItems: false,
    };
  }

  const items = [];
  const labelsToAddSummary = {};
  const labelsToRemoveSummary = {};
  let executableCount = 0;
  let vetoedCount = 0;

  for (const proposal of proposals) {
    const isVetoed = proposal.decision === "DENY";
    const action = proposal.proposedAction;
    const currentLabels = Array.isArray(proposal.email?.labels) ? proposal.email.labels : [];

    const addLabels = [];
    const removeLabels = [];

    if (!isVetoed) {
      executableCount += 1;

      // Determine exact Gmail label mutation based on action type
      switch (action) {
        case "ARCHIVE":
          // Archive removes INBOX label if present
          if (currentLabels.includes("INBOX")) {
            removeLabels.push("INBOX");
          }
          break;

        case "MARK_READ":
          // Mark read removes UNREAD label if present
          if (currentLabels.includes("UNREAD")) {
            removeLabels.push("UNREAD");
          }
          break;

        case "LABEL": {
          // Label applies the category tag e.g. InForge/Newsletters
          const categoryName = proposal.category || "General";
          const targetLabel = `InForge/${categoryName}`;
          if (!currentLabels.includes(targetLabel)) {
            addLabels.push(targetLabel);
          }
          break;
        }

        default:
          break;
      }

      // Record in aggregated summaries
      for (const label of addLabels) {
        labelsToAddSummary[label] = (labelsToAddSummary[label] || 0) + 1;
      }
      for (const label of removeLabels) {
        labelsToRemoveSummary[label] = (labelsToRemoveSummary[label] || 0) + 1;
      }
    } else {
      vetoedCount += 1;
    }

    items.push({
      id: proposal.id,
      emailId: proposal.email?.id || proposal.emailId,
      subject: proposal.email?.subject || "(No Subject)",
      from: proposal.email?.sender || proposal.email?.senderName || proposal.email?.from || "Unknown Sender",
      proposedAction: action,
      decision: proposal.decision,
      isVetoed,
      currentLabels,
      addLabels,
      removeLabels,
      reason: proposal.reason,
      confidence: proposal.confidence,
      riskLevel: proposal.riskLevel,
    });
  }

  return {
    totalSelected: proposals.length,
    executableCount,
    vetoedCount,
    hasVetoedItems: vetoedCount > 0,
    labelsToAddSummary,
    labelsToRemoveSummary,
    items,
  };
}
