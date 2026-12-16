import { describe, expect, it } from "vitest";
import { finishFromDuration, nextWorkingDay, workingDaysBetween } from "./calendar.js";

describe("working-day calendar", () => {
  const monToSat = [1, 2, 3, 4, 5, 6];
  const monToFri = [1, 2, 3, 4, 5];

  it("counts the start day as day one and skips non-working days", () => {
    expect(finishFromDuration("2027-01-04", 1, monToSat)).toBe("2027-01-04");
    expect(finishFromDuration("2027-01-04", 7, monToSat)).toBe("2027-01-11");
    expect(finishFromDuration("2027-01-04", 6, monToFri)).toBe("2027-01-11");
  });

  it("moves a start on a non-working day to the next working day", () => {
    expect(nextWorkingDay("2027-01-03", monToSat)).toBe("2027-01-04");
    expect(finishFromDuration("2027-01-02", 2, monToFri)).toBe("2027-01-05");
  });

  it("treats zero duration as a milestone on the start day", () => {
    expect(finishFromDuration("2027-01-04", 0, monToSat)).toBe("2027-01-04");
  });

  it("counts working days inclusively and round-trips with the finish calculation", () => {
    expect(workingDaysBetween("2027-01-04", "2027-01-11", monToSat)).toBe(7);
    expect(workingDaysBetween("2027-01-04", finishFromDuration("2027-01-04", 15, monToFri), monToFri)).toBe(15);
  });
});
