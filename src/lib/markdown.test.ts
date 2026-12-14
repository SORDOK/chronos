import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";

describe("renderMarkdown", () => {
  it("renders headings and emphasis", () => {
    const html = renderMarkdown("# Заголовок\n\n**жирный**");

    expect(html).toContain("<h1>Заголовок</h1>");
    expect(html).toContain("<strong>жирный</strong>");
  });

  it("removes scripts", () => {
    const html = renderMarkdown("<script>alert(1)</script>\n\nтекст");

    expect(html).not.toContain("<script");
    expect(html).toContain("текст");
  });
});
