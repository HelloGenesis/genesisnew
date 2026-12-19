"use client";

import { track } from "@vercel/analytics";

/**
 * HIRING EVENTS (the redesign brief's analytics list), with no personal
 * data: never a name, email, phone, organisation, budget figure or brief
 * text. Only which path, division, product, step and outcome.
 */
export type HireEvent =
  | "hero_explore_subscriptions"
  | "hero_start_project"
  | "subscription_view"
  | "subscription_checkout_start"
  | "subscription_checkout_complete"
  | "subscription_waitlist"
  | "project_start"
  | "project_division_selected"
  | "project_step_complete"
  | "project_submit_success"
  | "project_submit_error"
  | "case_study_similar_project"
  | "custom_from_subscription";

type Props = Record<string, string | number | boolean | undefined>;

export function hireEvent(name: HireEvent, props: Props = {}) {
  const clean = Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined)) as Record<string, string | number | boolean>;
  try {
    track(name, { ...clean, path: window.location.pathname });
  } catch {
    /* analytics never breaks the page */
  }
}
