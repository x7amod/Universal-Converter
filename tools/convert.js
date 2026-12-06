#!/usr/bin/env node
// Debug CLI: run the extension's own detection and conversion from Node.
//
// Usage:
//   node tools/convert.js "45 meters"
//   node tools/convert.js "45 meters" feet
//   node tools/convert.js "45 meters" meter feet
//
// The optional second unit is the expected detection; the optional last unit
// is the conversion target. With one unit after the text it is the target.
// Text may also be piped on stdin.

const fs = require('fs');
const path = require('path');

const supportsColor = (Boolean(process.stdout.isTTY) || process.env.FORCE_COLOR === '1') && process.env.NODE_ENV !== 'test';
const colors = {
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  dim: '\x1b[2m',
  bold: '\x1b[1m',
  reset: '\x1b[0m'
};

function color(text, code) {
  return supportsColor ? `${code}${text}${colors.reset}` : text;
}

const root = path.join(__dirname, '..');
const moduleFiles = [
  'data/conversion-data.js',
  'data/currency-mappings.js',
  'utils/unit-converter.js',
  'utils/currency-converter.js',
  'utils/conversion-detector.js'
];

global.window = {};
global.document = { location: { hostname: 'localhost' } };
for (const file of moduleFiles) {
  eval(fs.readFileSync(path.join(root, file), 'utf8'));
}

const UC = global.window.UnitConverter;
const unitConverter = new UC.UnitConverter();
UC.currencyConverter = new UC.CurrencyConverter();
if (global.window.UnitConverterData.initializeCurrencyPattern) {
  global.window.UnitConverterData.initializeCurrencyPattern();
}
const detector = new UC.ConversionDetector(unitConverter);

// Priority order comes from the detector; keep only types shaped as [value, unit].
const UNIT_TYPES = detector.unitPriorityOrder.filter(type =>
  type !== 'timezone' && type !== 'time' && detector.getCompiledPattern(type)
);

function line(label, value, valueColor) {
  const text = valueColor ? color(value, valueColor) : value;
  console.log(`${color(label.padEnd(19), colors.bold)} ${text}`);
}

// First regex match in the detector's priority order, without converting.
function findUnitMatch(text) {
  for (const type of UNIT_TYPES) {
    const pattern = detector.getCompiledPattern(type);
    const match = pattern && text.match(pattern);
    if (!match || match.length < 3) continue;
    const [, rawValue, rawUnit] = match;
    if (!rawValue || !rawUnit) continue;
    const unit = unitConverter.normalizeUnit(rawUnit);
    if (!unit) continue;
    // Normalization is case-sensitive for Nm; trust it over the matched pattern.
    return { type: unitConverter.getUnitType(unit) || type, value: parseFloat(rawValue), unit };
  }
  return null;
}

function parseDimensions(text) {
  const withUnits = detector.getCompiledPattern('dimensionsWithUnits');
  let match = withUnits && text.match(withUnits);
  if (match && match.length >= 5) {
    return {
      values: [match[1], match[3], match[5]].filter(Boolean).map(Number),
      units: [match[2], match[4], match[6]].filter(Boolean).map(unit => unitConverter.normalizeUnit(unit))
    };
  }
  const plain = detector.getCompiledPattern('dimensions');
  match = plain && text.match(plain);
  if (match && match.length >= 5) {
    const values = [match[1], match[2], match[3]].filter(Boolean).map(Number);
    const unit = unitConverter.normalizeUnit(match[4]);
    return { values, units: values.map(() => unit) };
  }
  return null;
}

function printUnitConversions(match, outputUnit) {
  const target = outputUnit
    ? unitConverter.normalizeUnit(outputUnit)
    : unitConverter.getDefaultTargetUnit(match.unit, {});

  if (!target || unitConverter.getUnitType(target) !== match.type) {
    line('Conversion:', `cannot convert ${match.unit} (${match.type}) to ${outputUnit || target || 'the default unit'}`, colors.red);
    return;
  }

  const direct = unitConverter.convert(match.value, match.unit, target);
  if (direct === null) {
    line('Conversion:', `cannot convert ${match.unit} to ${target}`, colors.red);
    return;
  }

  const best = unitConverter.getBestUnit(direct, match.type, target, match.unit);
  line('Exact:', `${match.value} ${match.unit} = ${direct} ${target}`, colors.dim);
  line('Without autosizing:', unitConverter.formatResult(direct, target), colors.green);
  line('With autosizing:', unitConverter.formatResult(best.value, best.unit), colors.green);
}

function printDimensionConversions(text, baseline, outputUnit) {
  const dimensions = parseDimensions(text);
  const target = outputUnit
    ? unitConverter.normalizeUnit(outputUnit)
    : unitConverter.getDefaultTargetUnit(dimensions ? dimensions.units[0] : 'm', {});
  const validTarget = unitConverter.getUnitType(target) === 'length';

  if (dimensions && validTarget) {
    const converted = dimensions.values.map((value, index) =>
      unitConverter.convert(value, dimensions.units[index], target)
    );
    if (converted.some(value => value === null)) {
      line('Conversion:', `cannot convert all dimensions to ${target}`, colors.red);
    } else {
      const formatted = converted.map(value => Math.round(value * 100) / 100).join(' × ');
      line('Without autosizing:', `${formatted} ${unitConverter.getDisplayUnit(target)}`, colors.green);
    }
  } else if (dimensions) {
    line('Conversion:', `cannot convert dimensions to ${outputUnit}`, colors.red);
  }

  const sized = validTarget && outputUnit
    ? detector.findConversions(text, { lengthUnit: target }).find(result => result.type === 'dimensions')
    : baseline[0];
  line('With autosizing:', sized ? sized.converted : 'not detected', colors.green);
}

function printUsage() {
  console.log(color('Usage:', colors.bold), 'node tools/convert.js "<text>" [expected unit] [output unit]');
  console.log('       echo "<text>" | node tools/convert.js [expected unit] [output unit]');
  console.log(color('Examples:', colors.bold));
  console.log('  node tools/convert.js "45 meters" feet');
  console.log('  node tools/convert.js "45 meters" meter feet');
}

function readStdin() {
  return new Promise(resolve => {
    const chunks = [];
    process.stdin.on('data', chunk => chunks.push(chunk));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    printUsage();
    return;
  }

  let [text, ...units] = argv;
  const pipedText = process.stdin.isTTY ? '' : (await readStdin()).trim();
  if (pipedText) {
    text = pipedText;
    units = argv;
  }
  if (!text) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  const expectedUnit = units.length >= 2 ? units[0] : null;
  const outputUnit = units.length >= 2 ? units[1] : units[0] || null;

  const baseline = detector.findConversions(text, {});
  const baselineType = baseline.length ? baseline[0].type : null;
  const match = (!baselineType || UNIT_TYPES.includes(baselineType)) ? findUnitMatch(text) : null;

  line('Input:', text, colors.cyan);
  if (expectedUnit) {
    const expected = unitConverter.normalizeUnit(expectedUnit);
    const expectedType = unitConverter.getUnitType(expected);
    const detected = match ? `${match.unit} (${match.type})` : (baselineType || 'nothing');
    const matches = match && match.unit === expected;
    const verdict = matches ? 'MATCH' : `MISMATCH, detected ${detected}`;
    line('Expected:', `${expectedUnit} (${expectedType || 'unknown unit'}) -> ${verdict}`, matches ? colors.green : colors.red);
  }

  if (baselineType) {
    line('Detected:', match ? `${baselineType} — ${match.unit}` : baselineType, colors.cyan);
    const result = baseline[0];
    line('Extension:', `${result.original} -> ${result.converted}`);
  } else if (match) {
    line('Detected:', `${match.type} — ${match.unit} (matched, no conversion under defaults)`, colors.cyan);
  } else {
    line('Detected:', 'nothing', colors.dim);
  }

  if (match) {
    printUnitConversions(match, outputUnit);
  } else if (baselineType === 'dimensions') {
    printDimensionConversions(text, baseline, outputUnit);
  } else if (baselineType === 'timezone' || baselineType === 'currency') {
    line('Autosizing:', `not applicable to ${baselineType}`, colors.dim);
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
