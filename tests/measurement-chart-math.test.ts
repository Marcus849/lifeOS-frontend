import assert from "node:assert/strict";
import test from "node:test";
import { getFiveYearTickDates, getLocalCalendarNoon, mapTimelinePosition } from "../src/measurement-chart-math.ts";

test("five-year axis uses three annual ticks with equal two-year intervals", () => {
  const ticks = getFiveYearTickDates(2022, 2026);
  assert.deepEqual(ticks.map((date) => date.getFullYear()), [2022, 2024, 2026]);
  assert.ok(ticks.every((date) => date.getMonth() === 0 && date.getDate() === 1));
});

test("five-year labels remain equally spaced over leap-year ranges", () => {
  const start = new Date(2021, 10, 28).getTime();
  const end = new Date(2026, 10, 29).getTime();
  const ticks = getFiveYearTickDates(2022, 2026);
  const positions = ticks.map((date) => mapTimelinePosition(date.getTime(), start, end, 18, 100));
  const gaps = positions.slice(1).map((position, index) => position - positions[index]);
  assert.ok(Math.abs(gaps[0] - gaps[1]) < 0.1, `Uneven year gaps: ${gaps.join(", ")}`);
});

test("five-year labels have room at narrow and wide chart widths", () => {
  const start = new Date(2021, 10, 28).getTime();
  const end = new Date(2026, 10, 29).getTime();
  const ticks = getFiveYearTickDates(2022, 2026);
  const positions = ticks.map((date) => mapTimelinePosition(date.getTime(), start, end, 18, 100));
  for (const chartWidth of [200, 240, 320, 480]) {
    const minGapPx = Math.min(...positions.slice(1).map((position, index) => (position - positions[index]) * chartWidth / 100));
    assert.ok(minGapPx > 34, `Labels too close at ${chartWidth}px: ${minGapPx}px`);
  }
});

test("a 5D point and its local date tick share the same x coordinate", () => {
  const start = new Date(2026, 10, 24).getTime();
  const end = new Date(2026, 10, 29).getTime();
  const pointDate = getLocalCalendarNoon(new Date(2026, 10, 28, 0).toISOString());
  const tickDate = new Date(2026, 10, 28, 12).getTime();
  assert.equal(
    mapTimelinePosition(pointDate, start, end, 18, 100),
    mapTimelinePosition(tickDate, start, end, 18, 100),
  );
  assert.equal(pointDate, getLocalCalendarNoon(new Date(2026, 10, 28, 23, 59).toISOString()));
});

test("a single reading is placed at its actual date instead of the left edge", () => {
  const start = new Date(2026, 10, 24).getTime();
  const end = new Date(2026, 10, 29).getTime();
  const todayNoon = new Date(2026, 10, 28, 12).getTime();
  const x = mapTimelinePosition(todayNoon, start, end, 18, 100);
  assert.equal(x, 91.8);
  assert.notEqual(x, 18);
});

test("timeline mapping clamps dates to the selected range", () => {
  assert.equal(mapTimelinePosition(0, 100, 200, 25, 100), 25);
  assert.equal(mapTimelinePosition(300, 100, 200, 25, 100), 100);
  assert.equal(mapTimelinePosition(150, 100, 100, 25, 100), 25);
});
