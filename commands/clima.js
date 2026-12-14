const CACHE_MS = 10 * 60 * 1000
const cache = new Map()

function weatherText(code) {
  const value = Number(code)

  if (value === 0) return 'Despejado ☀️'
  if (value === 1) return 'Mayormente despejado 🌤️'
  if (value === 2) return 'Parcialmente nublado ⛅'
  if (value === 3) return 'Nublado ☁️'
  if (value === 45 || value === 48) return 'Niebla 🌫️'
  if (value >= 51 && value <= 57) return 'Llovizna 🌦️'
  if (value >= 61 && value <= 67) return 'Lluvia 🌧️'
  if (value >= 71 && value <= 77) return 'Nieve ❄️'
  if (value >= 80 && value <= 82) return 'Chubascos 🌦️'
  if (value === 85 || value === 86) return 'Nevadas ❄️'
  if (value >= 95) return 'Tormenta ⛈️'
  return 'Condición desconocida 🌡️'
}

async function getJson(url, options = {}) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(8000),
    headers: { Accept: 'application/json' },
    ...options,
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

async function consultar(city) {
  const geoUrl =
    'https://geocoding-api.open-meteo.com/v1/search?name=' +
    encodeURIComponent(city) +
    '&count=1&language=es&format=json'
  const geo = await getJson(geoUrl)
  const place = geo?.results?.[0]
  if (!place || !Number.isFinite(Number(place.latitude)) || !Number.isFinite(Number(place.longitude))) return null

  const forecastUrl =
    'https://api.open-meteo.com/v1/forecast?latitude=' +
    encodeURIComponent(place.latitude) +
    '&longitude=' +
    encodeURIComponent(place.longitude) +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto'
  const data = await getJson(forecastUrl)
  const current = data?.current
  if (!current) return null

  const placeName = [place.name, place.country].filter(Boolean).join(', ')
  return [
    `${weatherText(current.weather_code)} en *${placeName}*`,
    `Temperatura: ${current.temperature_2m ?? '?'} °C (sensación ${current.apparent_temperature ?? '?'} °C)`,
    `Humedad: ${current.relative_humidity_2m ?? '?'} %`,
    `Viento: ${current.wind_speed_10m ?? '?'} km/h`,
  ].join('\n')
}

export default {
  name: 'clima',
  usage: '.clima [ciudad]',
  description: 'Muestra el clima actual de una ciudad con Open-Meteo (sin API key). Por defecto Bogotá.',

  async run(ctx) {
    const city = String(ctx.argsText || '').trim() || 'Bogotá'
    const key = city.toLocaleLowerCase('es')
    const cached = cache.get(key)

    if (cached && Date.now() - cached.at < CACHE_MS) {
      await ctx.reply(cached.text)
      return
    }

    try {
      const text = await consultar(city)
      if (!text) {
        await ctx.reply(`No encontré la ciudad "${city}". Prueba con otro nombre.`)
        return
      }
      cache.set(key, { at: Date.now(), text })
      await ctx.reply(text)
    } catch (error) {
      console.log(`[ERROR] Fallo .clima: ${error.message}`)
      await ctx.reply('No pude consultar el clima ahora. Intenta de nuevo en unos minutos.')
    }
  },
}
