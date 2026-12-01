import { describe, expect, it } from "vitest";
import { format, newNode, parse, receive, STAMP, tick } from "./hlc";

const A = "aaaaaaaaaaaaaaaa";
const B = "bbbbbbbbbbbbbbbb";

describe("hybrid logical clock", () => {
  it("formats stamps that sort as their times do", () => {
    const early = format({ wall: 999, counter: 35, node: B });
    const late = format({ wall: 1000, counter: 0, node: A });

    expect(early).toBe(`000000000000999-000z-${B}`);
    expect(early < late).toBe(true);
    expect(parse(late)).toEqual({ wall: 1000, counter: 0, node: A });
    expect(STAMP.test(late)).toBe(true);
  });

  it("follows the wall time, and counts within one millisecond", () => {
    const first = tick(null, A, 1000);
    const second = tick(first, A, 1000);
    const third = tick(second, A, 2000);

    expect(parse(first)).toEqual({ wall: 1000, counter: 0, node: A });
    expect(parse(second)).toEqual({ wall: 1000, counter: 1, node: A });
    expect(parse(third)).toEqual({ wall: 2000, counter: 0, node: A });
  });

  it("never goes back when the wall clock does", () => {
    const first = tick(null, A, 5000);
    const second = tick(first, A, 1000);

    expect(second > first).toBe(true);
  });

  it("stamps after anything it received, however far behind its own wall clock is", () => {
    const theirs = tick(null, B, 9000);
    const mine = tick(receive(tick(null, A, 1000), theirs, A), A, 1000);

    expect(mine > theirs).toBe(true);
    expect(parse(mine).node).toBe(A);
  });

  it("keeps its own clock when it's later than what it received", () => {
    const mine = tick(null, A, 9000);

    expect(receive(mine, tick(null, B, 1000), A)).toBe(mine);
  });

  it("makes random nodes", () => {
    expect(newNode()).toMatch(/^[0-9a-f]{16}$/);
    expect(newNode()).not.toBe(newNode());
  });
});
