"use client";

import { useEffect } from "react";

// Tidies the screens for a read-only (Auditor) account by hiding the controls that change things.
// This is presentation only: the server refuses every change, whether or not a button is hidden.
// One place for all pages, recognising a control by how its label starts.
const CHANGES = /^\s*[+＋]?\s*(add|create|new|save|submit|approve|reject|delete|remove|edit|assign|reassign|upload|send|resend|reopen|complete|finalise|finalize|cancel (wo|work|request|leave)|log (effort|time|leave)|apply|import|register|update|deactivate|activate|reset|mark|return|sign|publish|post|comment|start|record|attach|confirm|auto-schedule|schedule|rate|take|request|withdraw|archive|restore|lock|unlock|override|pick up|claim|accept|decline|enable|disable|turn (on|off)|sync|rebuild|recalculate|capture|refresh data|set|check email)\b/i;

export default function ReadOnlyButtons() {
  useEffect(() => {
    const root = document.querySelector("main");
    if (!root) return;
    // A timer, not requestAnimationFrame: that does not fire while the tab is in the background.
    let pending: ReturnType<typeof setTimeout> | null = null;
    const tidy = () => {
      pending = null;
      root.querySelectorAll<HTMLElement>('button, a[href$="/create"], a[href$="/new"], input[type="file"]').forEach((el) => {
        const label = el.textContent?.trim() || el.getAttribute("aria-label") || el.getAttribute("title") || "";
        const hide = (el as HTMLInputElement).type === "file" || CHANGES.test(label);
        if (hide) el.setAttribute("data-readonly-hidden", "");
        else el.removeAttribute("data-readonly-hidden");
      });
    };
    const watch = new MutationObserver(() => { if (!pending) pending = setTimeout(tidy, 50); });
    watch.observe(root, { childList: true, subtree: true, characterData: true });
    tidy();
    return () => { watch.disconnect(); if (pending) clearTimeout(pending); };
  }, []);

  return <style>{"[data-readonly-hidden]{display:none !important}"}</style>;
}
