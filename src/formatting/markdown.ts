export interface TextElement {
  type: string;
  from: number;
  length: number;
  attributes?: { url?: string };
}

const markers = new Map([
  ["```", "CODE"],
  ["**", "STRONG"],
  ["__", "UNDERLINE"],
  ["~~", "STRIKETHROUGH"],
  ["`", "MONOSPACED"],
  ["_", "EMPHASIZED"],
  ["*", "EMPHASIZED"],
]);

export function formatMarkdown(text: string): { text: string; elements: TextElement[] } {
  let clean = "";
  let index = 0;
  let cleanPosition = 0;
  let lineStart = true;
  const active = new Map<string, number>();
  const elements: TextElement[] = [];

  while (index < text.length) {
    const link = parseLink(text, index);
    if (link) {
      const length = utf16Length(link.label);
      elements.push({ type: "LINK", from: cleanPosition, length, attributes: { url: link.url } });
      clean += link.label;
      cleanPosition += length;
      index = link.next;
      lineStart = false;
      continue;
    }

    const current = text[index] as string;
    if (lineStart && (current === "#" || current === ">")) {
      const result = parseLineEntity(text, index, current === "#" ? "HEADING" : "QUOTE");
      if (result) {
        clean += result.value;
        const length = utf16Length(result.value);
        elements.push({ type: result.type, from: cleanPosition, length });
        cleanPosition += length;
        index = result.next;
        lineStart = false;
        continue;
      }
    }

    let handled = false;
    for (const [marker, type] of markers) {
      if (!text.startsWith(marker, index)) continue;
      const open = active.get(marker);
      if (open === undefined) {
        const closing = text.indexOf(marker, index + marker.length);
        const newline = text.indexOf("\n", index + marker.length);
        if (
          closing <= index + marker.length ||
          (marker !== "```" && newline !== -1 && closing > newline)
        ) {
          clean += marker;
          cleanPosition += utf16Length(marker);
        } else {
          active.set(marker, cleanPosition);
        }
      } else {
        const length = cleanPosition - open;
        if (length > 0) elements.push({ type, from: open, length });
        active.delete(marker);
      }
      index += marker.length;
      handled = true;
      break;
    }
    if (handled) {
      lineStart = false;
      continue;
    }

    clean += current;
    cleanPosition += utf16Length(current);
    index += 1;
    lineStart = current === "\n";
  }
  return { text: clean, elements };
}

function parseLink(
  text: string,
  index: number,
): { label: string; url: string; next: number } | null {
  if (text[index] !== "[") return null;
  const labelEnd = text.indexOf("]", index + 1);
  if (labelEnd < 0 || text[labelEnd + 1] !== "(") return null;
  const urlEnd = text.indexOf(")", labelEnd + 2);
  if (urlEnd < 0) return null;
  const label = text.slice(index + 1, labelEnd);
  const url = text.slice(labelEnd + 2, urlEnd);
  return label && url ? { label, url, next: urlEnd + 1 } : null;
}

function parseLineEntity(
  text: string,
  index: number,
  type: "HEADING" | "QUOTE",
): { type: string; value: string; next: number } | null {
  let contentStart = index + 1;
  if (type === "HEADING") {
    while (text[contentStart] === "#") contentStart += 1;
    if (text[contentStart] !== " ") return null;
  }
  if (text[contentStart] === " ") contentStart += 1;
  const newline = text.indexOf("\n", contentStart);
  const next = newline < 0 ? text.length : newline;
  const value = text.slice(contentStart, next);
  return value ? { type, value, next } : null;
}

function utf16Length(value: string): number {
  return value.length;
}
