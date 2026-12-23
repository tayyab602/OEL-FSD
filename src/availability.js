export function nextPublishedOpening(doctor, availability) {
  const now = new Date();
  for (let offset = 0; offset < 8; offset++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const weekday = date.getDay();
    const afterNow = now.toTimeString().slice(0, 5);
    const times = availability
      .filter(item => (item.doctorUid === doctor.id || item.doctorName === doctor.name)
        && Number(item.weekday) === weekday
        && (!offset || item.startTime > afterNow))
      .map(item => item.startTime)
      .sort();
    if (!times.length) continue;
    const [hourText, minuteText] = times[0].split(':');
    const hour = Number(hourText), minute = Number(minuteText);
    const label = `${date.toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' })}, ${new Date(2000, 0, 1, hour, minute).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })}`;
    const y = date.getFullYear(), m = String(date.getMonth() + 1).padStart(2, '0'), d = String(date.getDate()).padStart(2, '0');
    return { date: `${y}-${m}-${d}`, time: times[0], label };
  }
  return null;
}
