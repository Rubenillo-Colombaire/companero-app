const voiceFields = {
  phrase: { button: 'mic', status: 'collectionMicStatus', apply: () => interpret(true) },
  alertPhrase: { button: 'alertMicButton', status: 'alertMicStatus', apply: () => interpretAlert(true) },
};
let dictation = null;

function keyboardDictation(id) {
  finishDictation();
  $(id).focus();
  $(voiceFields[id].status).textContent = 'Toca el micrófono del teclado para dictar y después pulsa «Interpretar texto».';
}

function finishDictation(message, apply = false) {
  if (!dictation) return;
  const { id, recognition, base, final, interim, timer } = dictation;
  dictation = null;
  clearTimeout(timer);
  recognition.onend = recognition.onerror = recognition.onresult = null;
  try { recognition.abort(); } catch {}
  const field = $(id);
  field.readOnly = false;
  const captured = [final, interim].filter(Boolean).join(' ');
  field.value = [base, captured].filter(Boolean).join(' ');
  const { button, status, apply: interpretText } = voiceFields[id];
  $(button).textContent = 'Micrófono web';
  $(button).setAttribute('aria-pressed', 'false');
  $(status).textContent = message || (captured
    ? 'Texto capturado. Puedes corregirlo o añadir otro tramo.'
    : 'No se captó voz. Puedes reintentar o usar el micrófono del teclado.');
  if (apply && captured) interpretText();
}

function toggleDictation(id) {
  if (dictation?.id === id) {
    const current = dictation;
    if (current.timer) return;
    current.timer = setTimeout(() => finishDictation(undefined, true), 1200);
    try { current.recognition.stop(); } catch { finishDictation(undefined, true); }
    return;
  }
  finishDictation();
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    keyboardDictation(id);
    return;
  }
  const field = $(id);
  const { button, status } = voiceFields[id];
  try {
    const recognition = new Recognition();
    const current = { id, recognition, base: field.value.trim(), final: '', interim: '', timer: null };
    dictation = current;
    recognition.lang = 'es-ES';
    // El modo de una toma es más compatible. Cada toma conserva el texto anterior.
    recognition.continuous = !(/iP(?:hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    recognition.interimResults = true;
    recognition.onresult = event => {
      if (dictation !== current) return;
      const final = [], interim = [];
      for (const result of Array.from(event.results)) {
        const transcript = result[0]?.transcript?.trim();
        if (transcript) (result.isFinal ? final : interim).push(transcript);
      }
      current.final = final.join(' ');
      current.interim = interim.join(' ');
      field.value = [current.base, current.final, current.interim].filter(Boolean).join(' ');
    };
    recognition.onerror = event => {
      const messages = {
        'not-allowed': 'Permiso del micrófono bloqueado. Puedes usar el dictado del teclado.',
        'service-not-allowed': 'El navegador ha bloqueado el dictado web. Usa el micrófono del teclado.',
        'audio-capture': 'El navegador no encuentra el micrófono. Prueba el dictado del teclado.',
        network: 'Se interrumpió la conexión del dictado. Puedes seguir con el micrófono del teclado.',
      };
      finishDictation(messages[event.error], true);
    };
    recognition.onend = () => finishDictation(undefined, true);
    recognition.start();
    field.readOnly = true;
    $(button).textContent = 'Terminar dictado';
    $(button).setAttribute('aria-pressed', 'true');
    $(status).textContent = 'Escuchando… Puedes volver a pulsar para añadir otro tramo.';
  } catch {
    finishDictation('No se pudo iniciar el micrófono web. Prueba el dictado del teclado.');
  }
}

function trimVoice(text) {
  return text.replace(/^[\s,.;:–-]+|[\s,.;:–-]+$/gu, '').trim();
}

function splitVoicePlace(text) {
  // Una coma explícita tiene prioridad sobre «en» dentro del nombre del local.
  const separator = /\s*,\s*|\s+(?:localidad(?:\s+de)?|poblaci[oó]n(?:\s+de)?)\s+/iu.exec(text);
  const match = separator || [...text.matchAll(/\s+en\s+/giu)].at(-1);
  if (!match) return [trimVoice(text), ''];
  return [trimVoice(text.slice(0, match.index)), trimVoice(text.slice(match.index + match[0].length).replace(/^en\s+/iu, ''))];
}

function splitVoiceNotes(text) {
  const marker = /\b(?:(?:apunta|añade|pon(?:er)?|anota)\s+)?(?:en\s+)?(?:observaciones?|notas?)\s*[:,-]?\s*/iu.exec(text);
  if (!marker) return [text, ''];
  return [trimVoice(text.slice(0, marker.index)), trimVoice(text.slice(marker.index + marker[0].length))];
}

const voiceUnits = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9 };
const voiceNumbers = {
  ...voiceUnits, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16,
  diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21,
  veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27,
  veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60,
  setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, doscientas: 200,
  trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500,
  quinientas: 500, seiscientos: 600, seiscientas: 600, setecientos: 700, setecientas: 700,
  ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900, mil: 1000,
};
const numberWords = Object.keys(voiceNumbers).sort((a, b) => b.length - a.length)
  .map(word => word.replace(/[aeiou]/g, vowel => '[' + vowel + { a:'á', e:'é', i:'í', o:'ó', u:'ú' }[vowel] + ']')).join('|');
const wordAmount = '(?:' + numberWords + ')(?:\\s+(?:y\\s+)?(?:' + numberWords + ')){0,7}';
const digitsAmount = '(?:\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?|\\d+(?:[,.]\\d+)?)';
const voiceAmount = '(' + digitsAmount + '|(?:' + wordAmount + ')(?:\\s+coma\\s+(?:' + digitsAmount + '|' + wordAmount + '))?)';
const foldVoice = text => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

function parseVoiceAmount(text) {
  if (/^\d/.test(text)) {
    const spanishGrouping = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(text);
    return Number((spanishGrouping ? text.replace(/\./g, '') : text).replace(',', '.'));
  }
  const [whole, fraction] = foldVoice(text).split(/\s+coma\s+/);
  const sum = words => {
    let thousands = 0, current = 0;
    for (const word of words.split(/\s+/)) {
      if (word === 'mil') {
        thousands += (current || 1) * 1000;
        current = 0;
      } else {
        current += voiceNumbers[word] || 0;
      }
    }
    return thousands + current;
  };
  if (!fraction) return sum(whole);
  const words = fraction.split(/\s+/).filter(word => word !== 'y');
  const decimal = /^\d+$/.test(fraction) ? fraction : words.every(word => word in voiceUnits)
    ? words.map(word => voiceUnits[word]).join('') : sum(fraction);
  return Number(sum(whole) + '.' + decimal);
}

function interpret(silent = false) {
  const raw = val('phrase').trim();
  if (!raw) {
    if (!silent) $('parseInfo').textContent = 'Primero escribe o dicta la recogida.';
    return;
  }
  let [text, notes] = splitVoiceNotes(raw);
  const fields = {};
  const measurement = (suffix, field, prefix = '') => {
    const pattern = new RegExp('(?<![\\p{L}\\p{N}])(?<!\\d[.,])' + prefix + voiceAmount + '\\s*' + suffix + '(?![\\p{L}\\p{N}])', 'iu');
    const match = pattern.exec(text);
    if (!match) return;
    fields[field] = parseVoiceAmount(match[1]);
    // Lo que sigue a la primera cantidad no puede acabar dentro del nombre de la localidad.
    text = text.slice(0, match.index) + ' | ' + text.slice(match.index + match[0].length);
  };
  measurement('(?:kilogramos?|kilos?|kg)', 'kg');
  measurement('(?:€|euros?)\\s*(?:(?:en|de|pagad[oa]s?\\s+en)\\s+)?productos?(?:\\s+de\\s+limpieza)?', 'products');
  measurement('(?:€|euros?)(?:\\s*(?:(?:en|de|pagad[oa]s?\\s+en)\\s+)?(?:efectivo|met[aá]lico|dinero))?', 'cash');
  measurement('vales?', 'vouchers');
  measurement('filtros?\\s+(?:de\\s+)?malla', 'mesh');
  measurement('filtros?\\s+(?:de\\s+)?(?:l[aá]minas?\\s+(?:de\\s+)?)?(?:acero\\s+)?inox(?:idable)?', 'inox');
  measurement('filtros?(?:\\s+limpiad[oa]s?)?', 'filters', '(?:(?:limpieza\\s+de|(?:he\\s+)?limpi(?:ado|[eé]|ar))\\s+)?');

  const accumulated = /(?<!\p{L})acumulad[oa]s?(?!\p{L})/iu.test(text) && !/\bno\s+acumulad[oa]/iu.test(text);
  const place = trimVoice(text.split('|')[0]
    .replace(/^(?:apunta|anota|registra|nueva recogida|recogida|he recogido)\b\s*/iu, '')
    .replace(/\b(?:no\s+)?acumulad[oa]s?\b/giu, '')
    .replace(/(?:[\s,]+(?:he\s+recogido|recog[ií]|con|y|de|son|ha[n]?\s+sido))+[\s,]*$/iu, ''));
  const [client, town] = splitVoicePlace(place);
  for (const [field, value] of Object.entries({ client, town, notes, ...fields })) {
    if (value !== '') $(field).value = value;
  }
  if (accumulated || /\bno\s+acumulad[oa]/iu.test(text)) $('acc').value = accumulated ? 'si' : 'no';
  $('parseInfo').textContent = 'Revisa el cliente, la localidad y las cantidades antes de guardar.';
}

function voiceAlertDate(text) {
  const dates = /\b(?:para\s+(?:el\s+)?|el\s+)(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|\d{1,2}[/-]\d{1,2}(?:[/-]\d{4})?)\b|\b(?:para\s+)?(pasado\s+mañana|mañana|hoy)\b/iu;
  const match = dates.exec(text);
  if (!match) return [text, ''];
  const token = foldVoice(match[1] || match[2]);
  const date = new Date(iso() + 'T12:00:00');
  const relative = { hoy: 0, manana: 1, 'pasado manana': 2 };
  const weekdays = { lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6, domingo: 0 };
  if (token in relative) {
    date.setDate(date.getDate() + relative[token]);
  } else if (token in weekdays) {
    date.setDate(date.getDate() + ((weekdays[token] - date.getDay() + 7) % 7 || 7));
  } else {
    const [day, month, year = date.getFullYear()] = token.split(/[/-]/).map(Number);
    date.setFullYear(year, month - 1, day);
    if (date.getMonth() + 1 !== month || date.getDate() !== day) return [text, ''];
  }
  return [trimVoice(text.slice(0, match.index) + ' ' + text.slice(match.index + match[0].length)), date.toLocaleDateString('sv-SE')];
}

function interpretAlert(silent = false) {
  const raw = val('alertPhrase').trim();
  if (!raw) {
    if (!silent) $('alertMicStatus').textContent = 'Primero escribe o dicta el aviso.';
    return;
  }
  let [text, notes] = splitVoiceNotes(raw);
  const action = /\b(?:llevar|traer|entregar|recoger\s+también)\b/iu.exec(text);
  if (action) {
    notes = [trimVoice(text.slice(action.index)), notes].filter(Boolean).join('. ');
    text = trimVoice(text.slice(0, action.index));
  }
  const [place, day] = voiceAlertDate(text);
  const [client, town] = splitVoicePlace(trimVoice(place.replace(/^(?:(?:apunta|anota|crea)\s+(?:un\s+)?)?(?:aviso(?:\s+nuevo)?|nuevo\s+aviso)(?:\s+de|\s+para)?\b\s*/iu, '')));
  for (const [field, value] of Object.entries({ alertClient: client, alertTown: town, alertNotes: notes })) {
    if (value) $(field).value = value;
  }
  if (day) {
    $('alertPlan').value = 'si';
    fillAlertDays(day);
    updateAlertPlan();
    updateAlertOtherDate();
  }
  $('alertMicStatus').textContent = 'Revisa el establecimiento, la fecha y las observaciones antes de guardar.';
}
