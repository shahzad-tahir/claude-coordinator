// Why a pull request may not merge yet, or null when it may. The review bot never counts as a person.
export function mergeBlock(pr) {
  if (pr.state !== 'OPEN') return 'This PR is not open.';
  if (pr.draft) return 'Locked. This is a draft.';
  if (pr.merge === 'conflict') return `Locked. Fix the conflict with ${pr.base} first.`;
  if (pr.changes.length) return `Locked. ${pr.changes.join(' and ')} asked for changes.`;
  if (!pr.approved.length) return 'Locked until a person approves it and you confirm.';
  if (pr.checks.bad) return `Locked. ${pr.checks.bad} checks failed.`;
  if (pr.checks.run) return 'Locked until the checks finish. Then you confirm.';
  if (pr.merge !== 'ok') return 'Locked. GitHub is still working out if it can merge.';
  return null;
}
