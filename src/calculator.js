const maxExpressionLength = 120

export function calculate(expression) {
  const text = expression.trim().replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-')
  if (text.length > maxExpressionLength) throw new Error('Use a shorter calculation.')

  const number = /\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*/iy
  let position = 0
  function readNumber() {
    number.lastIndex = position
    const match = number.exec(text)
    if (!match) throw new Error('Enter a calculation such as 12 + 3.')
    position = number.lastIndex
    const value = Number(match[1])
    if (!Number.isFinite(value)) throw new Error('That number is too large.')
    return value
  }

  let total = 0
  let term = readNumber()
  while (position < text.length) {
    const operator = text[position++]
    if (!'+-*/'.includes(operator)) throw new Error('Use +, −, × or ÷ between numbers.')
    const value = readNumber()
    switch (operator) {
      case '*':
        term *= value
        break
      case '/':
        if (value === 0) throw new Error('Cannot divide by zero.')
        term /= value
        break
      default:
        total += term
        term = operator === '+' ? value : -value
    }
  }

  const result = total + term
  if (!Number.isFinite(result)) throw new Error('The result is too large.')
  return String(Number(result.toPrecision(15)))
}

export function setupCalculator() {
  const dialog = document.getElementById('calculator-dialog')
  const form = document.getElementById('calculator-form')
  const input = document.getElementById('calculator-expression')
  const result = document.getElementById('calculator-result')
  const error = document.getElementById('calculator-error')

  function resetFeedback() {
    input.removeAttribute('aria-invalid')
    result.value = '—'
    error.textContent = ''
    error.hidden = true
  }

  document.getElementById('nav-calculator').addEventListener('click', () => dialog.showModal())
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    resetFeedback()
    try {
      result.value = calculate(input.value)
    } catch (problem) {
      input.setAttribute('aria-invalid', 'true')
      error.hidden = false
      error.textContent = problem.message
    }
  })
  input.addEventListener('input', resetFeedback)
  input.addEventListener('keydown', (event) => {
    if (event.key === '=') {
      event.preventDefault()
      form.requestSubmit()
    }
  })
  document.getElementById('calculator-keypad').addEventListener('click', (event) => {
    const key = event.target.closest('[data-calc-key]')?.dataset.calcKey
    if (!key) return

    const start = input.selectionStart
    const end = input.selectionEnd
    if (key === 'clear') input.value = ''
    else if (key === 'backspace') input.setRangeText('', start === end ? Math.max(0, start - 1) : start, end, 'end')
    else if (input.value.length - (end - start) < maxExpressionLength) input.setRangeText(key, start, end, 'end')
    resetFeedback()
  })
}
