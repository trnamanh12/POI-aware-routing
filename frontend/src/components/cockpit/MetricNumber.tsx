import NumberFlow, { type Format } from '@number-flow/react';

interface MetricNumberProps {
  value: number;
  format?: Format;
  prefix?: string;
  suffix?: string;
}

export function MetricNumber({ value, format, prefix = '', suffix = '' }: MetricNumberProps) {
  const isCustomElementDefined =
    typeof customElements !== 'undefined' && Boolean(customElements.get('number-flow-react'));

  if (!isCustomElementDefined) {
    const formatted = new Intl.NumberFormat('en-US', format).format(value);
    return (
      <>
        {prefix}
        {formatted}
        {suffix}
      </>
    );
  }

  return (
    <NumberFlow
      value={value}
      format={format}
      prefix={prefix}
      suffix={suffix}
      respectMotionPreference
    />
  );
}
