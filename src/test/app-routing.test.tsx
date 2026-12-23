import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";
import {
  buildDailyQuiz,
  getScheduleAccess,
  getWordsForDate,
  vocabulary,
  type DailyRotationState,
} from "@/lib/vocabulary";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });
});

describe("Daily vocabulary schedule", () => {
  it.each([
    ["7:59 AM", "2026-11-18T07:59:00", [false, false, false, false]],
    ["8:00 AM", "2026-11-18T08:00:00", [true, false, false, false]],
    ["1:59 PM", "2026-11-18T13:59:00", [true, false, false, false]],
    ["2:00 PM", "2026-11-18T14:00:00", [true, true, false, false]],
    ["7:29 PM", "2026-11-18T19:29:00", [true, true, false, false]],
    ["7:30 PM", "2026-11-18T19:30:00", [true, true, true, false]],
    ["8:59 PM", "2026-11-18T20:59:00", [true, true, true, false]],
    ["9:00 PM", "2026-11-18T21:00:00", [true, true, true, true]],
  ])("unlocks the expected slots at %s", (_label, time, expected) => {
    const schedule = getScheduleAccess(new Date(time), false);
    expect([schedule.morning, schedule.afternoon, schedule.evening, schedule.quiz]).toEqual(
      expected,
    );
  });
});

describe("Daily vocabulary selection", () => {
  it("returns three unique words with different starting letters and reuses a saved plan", () => {
    const dateKey = "2026-11-18";
    const initial = getWordsForDate(dateKey);
    const plan: DailyRotationState = {
      appearanceCounts: {},
      dailyPlans: { [dateKey]: [initial[0].id, initial[1].id, initial[2].id] },
    };
    const words = getWordsForDate(dateKey, plan);

    expect(words).toHaveLength(3);
    expect(new Set(words.map((word) => word.id)).size).toBe(3);
    expect(new Set(words.map((word) => word.word[0]?.toLowerCase())).size).toBe(3);
    expect(words.map((word) => word.id)).toEqual(initial.map((word) => word.id));
  });

  it("uses other starting letters than the prior day when equally unseen choices allow it", () => {
    const priorLetters = new Set(["a", "b", "c"]);
    const plan: DailyRotationState = {
      appearanceCounts: {},
      dailyPlans: {
        "2026-11-17": ["adapt", "brief", "curious"],
      },
    };
    const nextWords = getWordsForDate("2026-11-18", plan);

    expect(nextWords.every((word) => !priorLetters.has(word.word.charAt(0).toLowerCase()))).toBe(
      true,
    );
  });

  it("falls back to the next-lowest counts to preserve three distinct initials", () => {
    const appearanceCounts = Object.fromEntries(vocabulary.map((word) => [word.id, 1]));
    appearanceCounts["adapt"] = 0;
    appearanceCounts["bold"] = 0;
    const words = getWordsForDate("2026-11-18", { appearanceCounts, dailyPlans: {} });

    expect(words).toHaveLength(3);
    expect(new Set(words.map((word) => word.word[0]?.toLowerCase())).size).toBe(3);
    expect(words.filter((word) => appearanceCounts[word.id] === 0)).toHaveLength(2);
  });

  it("does not repeat a word until every library word has appeared", () => {
    const rotation: DailyRotationState = { appearanceCounts: {}, dailyPlans: {} };
    const appeared = new Set<string>();

    expect(vocabulary).toHaveLength(402);
    for (let day = 0; appeared.size < vocabulary.length; day += 1) {
      const dateKey = new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
      const words = getWordsForDate(dateKey, rotation);
      for (const word of words) {
        expect(
          appeared.has(word.id),
          `${word.id} repeated on ${dateKey}; ${vocabulary.length - appeared.size} unseen`,
        ).toBe(false);
        appeared.add(word.id);
        rotation.appearanceCounts[word.id] = (rotation.appearanceCounts[word.id] ?? 0) + 1;
      }
      rotation.dailyPlans[dateKey] = [words[0].id, words[1].id, words[2].id];
    }

    expect(appeared.size).toBe(vocabulary.length);
  });

  it("does not reassign an unseen daily-plan word when slots were skipped", () => {
    const rotation: DailyRotationState = { appearanceCounts: {}, dailyPlans: {} };
    const assigned = new Set<string>();

    for (let day = 0; assigned.size < vocabulary.length; day += 1) {
      const dateKey = new Date(Date.UTC(2026, 0, day + 1)).toISOString().slice(0, 10);
      const words = getWordsForDate(dateKey, rotation);
      for (const word of words) {
        expect(assigned.has(word.id), `${word.id} was reassigned on ${dateKey}`).toBe(false);
        assigned.add(word.id);
      }
      rotation.dailyPlans[dateKey] = [words[0].id, words[1].id, words[2].id];
    }

    expect(assigned.size).toBe(vocabulary.length);
  });
});

describe("Daily quiz", () => {
  it("builds four question types for each of the three daily words", () => {
    const words = getWordsForDate("2026-11-18");
    const questions = buildDailyQuiz(words);

    expect(questions).toHaveLength(12);
    for (const word of words) {
      const wordQuestions = questions.filter((question) => question.wordId === word.id);
      expect(wordQuestions).toHaveLength(4);
      expect(new Set(wordQuestions.map((question) => question.type)).size).toBe(4);
    }
    for (const question of questions) {
      expect(question.choices).toHaveLength(4);
      expect(new Set(question.choices).size).toBe(4);
      expect(question.choices).toContain(question.answer);
    }
    expect(new Set(questions.map((question) => question.type))).toEqual(
      new Set(["Synonym", "Antonym", "Meaning", "Sentence usage"]),
    );
  });
});
