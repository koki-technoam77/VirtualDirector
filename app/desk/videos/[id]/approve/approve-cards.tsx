"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { answerFromKey, answerFromSwipe } from "@/lib/approval-input";
import { answerSegmentAction, approveVideoAction } from "../cutplan-actions";

export type Card = {
  segmentIndex: number;
  text: string;
  reason: string;
  caution?: string;
  seconds: number;
  approved: boolean | null;
};

const ROUNDING = 10;

export function ApproveCards({ id, cards, alreadyApproved }: { id: string; cards: Card[]; alreadyApproved: boolean }) {
  const [answers, setAnswers] = useState<(boolean | null)[]>(cards.map((c) => c.approved));
  const [position, setPosition] = useState(() => {
    const first = cards.findIndex((c) => c.approved === null);
    return first === -1 ? cards.length : first;
  });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(alreadyApproved);
  const [pending, startTransition] = useTransition();
  const touchX = useRef<number | null>(null);

  const answer = (ok: boolean) => {
    if (pending || position >= cards.length) return;
    const card = cards[position];
    startTransition(async () => {
      const res = await answerSegmentAction(id, card.segmentIndex, ok);
      if (res?.error) return setError(res.error);
      setError(null);
      setDone(false);
      setAnswers((a) => a.map((v, i) => (i === position ? ok : v)));
      setPosition((p) => p + 1);
    });
  };
  const answerRef = useRef(answer);
  useEffect(() => {
    answerRef.current = answer;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const pressed = answerFromKey(e.key);
      if (pressed !== null) answerRef.current(pressed);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const approve = () =>
    startTransition(async () => {
      const res = await approveVideoAction(id);
      if (res?.error) return setError(res.error);
      setError(null);
      setDone(true);
    });

  if (position >= cards.length) {
    const kept = cards.filter((_, i) => answers[i] === true);
    const seconds = Math.round(kept.reduce((s, c) => s + c.seconds, 0) * ROUNDING) / ROUNDING;
    return (
      <section>
        <p>
          {kept.length} of {cards.length} segments kept, {seconds} seconds in total.
        </p>
        {done ? <p role="status">Approved. Thank you.</p> : null}
        <button type="button" onClick={approve} disabled={pending || done}>
          I approve this video
        </button>
        {error ? <p role="alert">{error}</p> : null}
      </section>
    );
  }
  const card = cards[position];
  return (
    <section
      onTouchStart={(e) => {
        touchX.current = e.touches[0].clientX;
      }}
      onTouchEnd={(e) => {
        if (touchX.current === null) return;
        const dx = e.changedTouches[0].clientX - touchX.current;
        touchX.current = null;
        const swiped = answerFromSwipe(dx);
        if (swiped !== null) answer(swiped);
      }}
    >
      <p>
        Card {position + 1} of {cards.length}
      </p>
      <blockquote>{card.text}</blockquote>
      <p>Why: {card.reason}</p>
      {card.caution ? <p>Caution: {card.caution}</p> : null}
      <button type="button" onClick={() => answer(true)} disabled={pending}>
        OK to publish
      </button>{" "}
      <button type="button" onClick={() => answer(false)} disabled={pending}>
        Cut this
      </button>
      <p>Swipe right or press the right arrow to publish; swipe left or press the left arrow to cut.</p>
      {error ? <p role="alert">{error}</p> : null}
    </section>
  );
}
