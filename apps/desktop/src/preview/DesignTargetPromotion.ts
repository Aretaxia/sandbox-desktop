const INTERACTIVE_LEAF_TAGS = new Set(["a", "button", "input", "textarea", "select", "summary"]);

export function resolveDesignPickTarget(
  raw: Element | null,
  options?: {
    readonly drillDown?: boolean;
    readonly currentSelected?: Element | null;
  },
): Element | null {
  if (!raw) return null;
  if (options?.drillDown) return raw;
  const tag = raw.tagName ? raw.tagName.toLowerCase() : "";
  if (INTERACTIVE_LEAF_TAGS.has(tag)) return raw;
  const interactiveAncestor = typeof raw.closest === "function" ? raw.closest("a, button") : null;
  if (!interactiveAncestor || interactiveAncestor === raw) return raw;
  // Once the user has drilled into a child of this link/button, keep picking children inside it.
  const current = options?.currentSelected ?? null;
  if (
    current &&
    current !== interactiveAncestor &&
    typeof interactiveAncestor.contains === "function" &&
    interactiveAncestor.contains(current)
  ) {
    return raw;
  }
  return interactiveAncestor;
}
