const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  CAD: 'CA$',
  AUD: 'A$',
  NZD: 'NZ$',
  GBP: '£',
  EUR: '€',
};

export function formatCurrency(amount: number, currency: string = 'USD'): string {
  const symbol = CURRENCY_SYMBOLS[currency] || currency;
  return `${symbol}${amount.toFixed(2)}`;
}

export function getCurrencySymbol(currency: string): string {
  return CURRENCY_SYMBOLS[currency] || currency;
}

export async function convertCurrency(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  supabaseUrl: string,
  anonKey: string
): Promise<number> {
  if (fromCurrency === toCurrency) {
    return amount;
  }

  try {
    const response = await fetch(
      `${supabaseUrl}/functions/v1/currency-service?action=convert&from=${fromCurrency}&to=${toCurrency}&amount=${amount}`,
      {
        headers: {
          'Authorization': `Bearer ${anonKey}`,
          'Content-Type': 'application/json',
        },
      }
    );

    if (!response.ok) {
      throw new Error('Currency conversion failed');
    }

    const data = await response.json();
    return data.converted || amount;
  } catch (error) {
    console.error('Error converting currency:', error);
    return amount;
  }
}

export const SUPPORTED_COUNTRIES = [
  { code: 'USA', name: 'United States', currency: 'USD' },
  { code: 'Canada', name: 'Canada', currency: 'CAD' },
  { code: 'Australia', name: 'Australia', currency: 'AUD' },
  { code: 'New Zealand', name: 'New Zealand', currency: 'NZD' },
  { code: 'UK', name: 'United Kingdom', currency: 'GBP' },
  { code: 'Brazil', name: 'Brazil', currency: 'USD' },
];

export const SUPPORTED_CURRENCIES = ['USD', 'CAD', 'AUD', 'NZD', 'GBP', 'EUR'];

export function getCountryCurrency(countryCode: string): string {
  const country = SUPPORTED_COUNTRIES.find(c => c.code === countryCode);
  return country?.currency || 'USD';
}
