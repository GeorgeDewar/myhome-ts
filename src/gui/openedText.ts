/** When a plan was last opened, such as "2 hours ago", or the date once it is more than a week ago. */
export const openedText = (opened: number, now: number) => {
  const minutes = Math.round((now - opened) / 60_000);
  if (minutes < 1) return "just now";
  const format = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (minutes < 60) return format.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  if (hours < 24) return format.format(-hours, "hour");
  const days = Math.round(hours / 24);
  if (days <= 7) return format.format(-days, "day");
  return new Date(opened).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
};
