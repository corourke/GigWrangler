import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { RecordField } from './RecordField'

describe('RecordField: a label over a value, on every equipment record page', () => {
  it('shows the label and the value', () => {
    render(<RecordField label="Category">Audio</RecordField>)
    expect(screen.getByText('Category')).toBeInTheDocument()
    expect(screen.getByText('Audio')).toBeInTheDocument()
  })

  it('shows a dash for an empty value, never "None" and never hidden', () => {
    const { rerender } = render(<RecordField label="Type">{''}</RecordField>)
    expect(screen.getByText('Type')).toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
    rerender(<RecordField label="Type">{null}</RecordField>)
    expect(screen.getByText('—')).toBeInTheDocument()
    rerender(<RecordField label="Type">{undefined}</RecordField>)
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.queryByText('None')).not.toBeInTheDocument()
  })

  it('a zero is a value', () => {
    render(<RecordField label="Quantity">{0}</RecordField>)
    expect(screen.getByText('0')).toBeInTheDocument()
  })

  it('uses the small uppercase label style', () => {
    render(<RecordField label="Serial number">SN-1</RecordField>)
    expect(screen.getByText('Serial number').className).toContain('uppercase')
    expect(screen.getByText('Serial number').className).toContain('text-xs')
  })
})
