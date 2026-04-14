sed -i "s/const dataLine = lines.find(l => l.startsWith('data: '));/const dataLine = lines.find((l: string) => l.startsWith('data: '));/" dashboard/src/app/page.tsx
