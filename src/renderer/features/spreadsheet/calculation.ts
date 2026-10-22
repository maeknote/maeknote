import type { SpreadsheetDocument } from './model'

type Value = string | number | boolean | Value[]
const address = (label: string): [number, number] => {
  const match = /^\$?([A-Z]+)\$?(\d+)$/i.exec(label)
  if (!match) throw new Error('#REF!')
  let column = 0
  for (const char of match[1].toUpperCase()) column = column * 26 + char.charCodeAt(0) - 64
  return [Number(match[2]) - 1, column - 1]
}
const numeric = (value: Value): number => {
  if (Array.isArray(value)) throw new Error('#VALUE!')
  const number = value === '' ? 0 : Number(value)
  if (!Number.isFinite(number)) throw new Error('#VALUE!')
  return number
}

/** Dependency-free, bounded formula interpreter. No eval, network access or code execution. */
export class CalculationEngine {
  private cache = new Map<string, Value>()
  private visiting = new Set<string>()
  private document: SpreadsheetDocument | null = null
  private steps = 0
  reset(document: SpreadsheetDocument): void {
    this.document = document
    this.cache.clear()
    this.visiting.clear()
    this.steps = 0
  }
  dispose(): void {
    this.document = null
    this.cache.clear()
    this.visiting.clear()
  }
  value(row: number, column: number): string {
    try {
      const key = `${row}:${column}`
      const result = this.cache.has(key) ? this.cache.get(key)! : this.cell(row, column)
      return Array.isArray(result) ? '#VALUE!' : String(result)
    } catch (error) {
      return error instanceof Error ? error.message : '#ERROR!'
    }
  }
  private cell(row: number, column: number): Value {
    if (++this.steps > 2_000_000) throw new Error('#LIMIT!')
    if (row < 0 || column < 0 || row >= 50_000 || column >= 200) throw new Error('#REF!')
    const key = `${row}:${column}`
    if (this.cache.has(key)) return this.cache.get(key)!
    const raw = this.document?.rows[row]?.cells[column] ?? ''
    if (!raw.startsWith('=')) {
      this.cache.set(key, raw)
      return raw
    }
    if (this.visiting.has(key)) throw new Error('#CYCLE!')
    if (this.visiting.size >= 200) throw new Error('#LIMIT!')
    this.visiting.add(key)
    try {
      const result = this.evaluate(raw.slice(1))
      this.cache.set(key, result)
      return result
    } finally {
      this.visiting.delete(key)
    }
  }
  private evaluate(formula: string): Value {
    const tokens =
      formula.match(
        /"(?:[^"]|"")*"|\$?[A-Za-z_][A-Za-z_0-9.$]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|<>|<=|>=|[+\-*/^&=<>():,]|#[A-Z/0-9]+[!?]?|\S/g
      ) ?? []
    if (tokens.length > 5000) throw new Error('#LIMIT!')
    let nesting = 0
    for (const token of tokens) {
      if (token === '(' && ++nesting > 200) throw new Error('#LIMIT!')
      if (token === ')') nesting--
    }
    let cursor = 0
    const take = (): string => tokens[cursor++] ?? ''
    const expect = (token: string): void => {
      if (take() !== token) throw new Error('#ERROR!')
    }
    const primary = (): Value => {
      const token = take()
      if (!token) throw new Error('#ERROR!')
      if (token === '+' || token === '-') return numeric(primary()) * (token === '-' ? -1 : 1)
      if (token === '(') {
        const value = expression(0)
        expect(')')
        return value
      }
      if (token.startsWith('"')) return token.slice(1, -1).replaceAll('""', '"')
      if (/^#/.test(token)) throw new Error(token)
      if (/^[\d.]/.test(token)) return Number(token)
      if (/^(TRUE|FALSE)$/i.test(token)) return token.toUpperCase() === 'TRUE'
      if (tokens[cursor] === '(') {
        take()
        if (token.toUpperCase() === 'IF') {
          const arguments_: string[][] = []
          let argument: string[] = [],
            depth = 0
          while (cursor < tokens.length) {
            const next = take()
            if (next === ')' && depth === 0) {
              arguments_.push(argument)
              break
            }
            if (next === ',' && depth === 0) {
              arguments_.push(argument)
              argument = []
              continue
            }
            if (next === '(') depth++
            if (next === ')') depth--
            argument.push(next)
          }
          if (arguments_.length < 2 || arguments_.length > 3) throw new Error('#ERROR!')
          const condition = this.evaluate(arguments_[0].join(' '))
          const chosen = arguments_[condition ? 1 : 2]
          return chosen?.length ? this.evaluate(chosen.join(' ')) : ''
        }
        const args: Value[] = []
        if (tokens[cursor] !== ')') {
          do {
            args.push(expression(0))
            if (tokens[cursor] !== ',') break
            take()
          } while (cursor < tokens.length)
        }
        expect(')')
        const flat: Array<string | number | boolean> = []
        const flatten = (value: Value): void => {
          if (Array.isArray(value)) value.forEach(flatten)
          else flat.push(value)
        }
        args.forEach(flatten)
        const numbers = flat
          .filter((value) => value !== '' && Number.isFinite(Number(value)))
          .map(Number)
        switch (token.toUpperCase()) {
          case 'SUM':
            return numbers.reduce((sum, value) => sum + value, 0)
          case 'AVERAGE':
            if (!numbers.length) throw new Error('#DIV/0!')
            return numbers.reduce((sum, value) => sum + value, 0) / numbers.length
          case 'MIN':
            return numbers.length ? numbers.reduce((a, b) => Math.min(a, b)) : 0
          case 'MAX':
            return numbers.length ? numbers.reduce((a, b) => Math.max(a, b)) : 0
          case 'COUNT':
            return numbers.length
          case 'COUNTA':
            return flat.filter((value) => value !== '').length
          case 'ABS':
            return Math.abs(numeric(args[0]))
          case 'ROUND':
            return Number(
              numeric(args[0]).toFixed(Math.max(0, Math.min(15, numeric(args[1] ?? 0))))
            )
          default:
            throw new Error('#NAME?')
        }
      }
      const [row, column] = address(token)
      if (tokens[cursor] !== ':') return this.cell(row, column)
      take()
      const [lastRow, lastColumn] = address(take())
      if ((Math.abs(lastRow - row) + 1) * (Math.abs(lastColumn - column) + 1) > 500_000)
        throw new Error('#LIMIT!')
      const values: Value[] = []
      for (let r = Math.min(row, lastRow); r <= Math.max(row, lastRow); r++)
        for (let c = Math.min(column, lastColumn); c <= Math.max(column, lastColumn); c++)
          values.push(this.cell(r, c))
      return values
    }
    const precedence: Record<string, number> = {
      '=': 1,
      '<>': 1,
      '<': 1,
      '>': 1,
      '<=': 1,
      '>=': 1,
      '&': 2,
      '+': 3,
      '-': 3,
      '*': 4,
      '/': 4,
      '^': 5
    }
    const expression = (minimum: number): Value => {
      let left = primary()
      while (cursor < tokens.length && (precedence[tokens[cursor]] ?? -1) >= minimum) {
        const operator = take(),
          priority = precedence[operator]
        const right = expression(priority + (operator === '^' ? 0 : 1))
        if (operator === '&') left = String(left) + String(right)
        else if (operator === '=') left = String(left) === String(right)
        else if (operator === '<>') left = String(left) !== String(right)
        else {
          const a = numeric(left),
            b = numeric(right)
          if (operator === '/' && b === 0) throw new Error('#DIV/0!')
          switch (operator) {
            case '+':
              left = a + b
              break
            case '-':
              left = a - b
              break
            case '*':
              left = a * b
              break
            case '/':
              left = a / b
              break
            case '^':
              left = a ** b
              break
            case '<':
              left = a < b
              break
            case '>':
              left = a > b
              break
            case '<=':
              left = a <= b
              break
            case '>=':
              left = a >= b
              break
          }
        }
      }
      return left
    }
    const result = expression(0)
    if (typeof result === 'number' && !Number.isFinite(result)) throw new Error('#NUM!')
    if (cursor !== tokens.length) throw new Error('#ERROR!')
    return result
  }
}
