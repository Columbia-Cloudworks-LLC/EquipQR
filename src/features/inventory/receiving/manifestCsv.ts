import Papa from 'papaparse';
export function parseSheet(text: string) {
  const parsed = Papa.parse<string[]>(text.trim(), {
    skipEmptyLines: 'greedy',
    dynamicTyping: false,
    delimitersToGuess: [',', '\t', ';'],
  });
  const [headers = [], ...rows] = parsed.data;
  return { headers, rows, error: parsed.errors[0]?.message };
}
