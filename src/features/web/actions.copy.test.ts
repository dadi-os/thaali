// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

const copied: string[] = [];
const noted: string[] = [];
vi.mock("../../shared/desktop/clipboard", () => ({ copyText: async (text: string) => void copied.push(text) }));
vi.mock("../../contexts/note", () => ({ note: (text: string) => void noted.push(text) }));

import { copyTabAddress, fieldSelection } from "./actions";

afterEach(() => {
  copied.length = 0;
  noted.length = 0;
  document.body.innerHTML = "";
});

describe("Copy Tab Address", () => {
  it("copies the tab's address and says so", async () => {
    await copyTabAddress("https://now.example/page");
    expect(copied).toEqual(["https://now.example/page"]);
    expect(noted).toEqual(["Address copied"]);
  });

  it("leaves the address alone while text is selected in a field", async () => {
    const field = document.createElement("input");
    field.value = "https://typed.example/";
    document.body.append(field);
    field.focus();
    field.setSelectionRange(0, 5);
    document.execCommand = vi.fn(() => true);
    expect(fieldSelection()).toBe(true);
    await copyTabAddress("https://now.example/page");
    expect(copied).toEqual([]);
    expect(document.execCommand).toHaveBeenCalledWith("copy");
  });

  it("copies the address when a field is focused with nothing selected", async () => {
    const field = document.createElement("input");
    field.value = "abc";
    document.body.append(field);
    field.focus();
    field.setSelectionRange(1, 1);
    expect(fieldSelection()).toBe(false);
    await copyTabAddress("https://now.example/page");
    expect(copied).toEqual(["https://now.example/page"]);
  });
});
