export function guestContact(name: unknown, phone: unknown) {
  const guestName = typeof name === 'string' ? name.trim() : '';
  const guestPhone = typeof phone === 'string' ? phone.trim() : '';
  const digits = guestPhone.replace(/\D/g, '');
  if (
    guestName.length < 2 ||
    guestName.length > 120 ||
    !/^\+?[\d\s().-]+$/.test(guestPhone) ||
    digits.length < 7 ||
    digits.length > 15
  ) {
    return null;
  }
  return { name: guestName, phone: guestPhone, digits };
}
