// Функция для проверки переменной окружения на существование
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Не задана переменная окружения 
  ${name}`);
  }
  return value;
}
