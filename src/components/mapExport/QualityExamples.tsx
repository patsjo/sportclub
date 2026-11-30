import { Col, Row, theme, Typography } from 'antd';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';
import { IMapQualityExample, MapQuality } from '../../models/mapExportModel';
import { formatScale } from './mapExportHelper';

/** A picture to choose (a quality, a frame), framed in the primary colour when chosen */
export const ExampleButton = styled.button<{ $selected: boolean; $color: string; $border: string }>`
  display: block;
  width: 100%;
  max-width: 360px;
  padding: 0;
  border: 2px solid ${props => (props.$selected ? props.$color : props.$border)};
  border-radius: 6px;
  overflow: hidden;
  background: #ffffff;
  cursor: pointer;

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }
`;

const ExampleImage = styled.img`
  display: block;
  width: 100%;
  aspect-ratio: 1;
  object-fit: cover;
  /* Smooth as when it is printed, not pixels */
  image-rendering: auto;
`;

interface IQualityExamplesProps {
  /** mapExport.php */
  url: string;
  /** In the address, another when the examples are changed */
  version?: string;
  example: IMapQualityExample;
  scale: number;
  /** A quality that can't be chosen (e.g. not sold on the paper) is shown, but can't be clicked */
  qualities: { quality: MapQuality; label: string; zoom: number; disabled?: boolean }[];
  selected: MapQuality;
  onSelect: (quality: MapQuality) => void;
}

export const exampleUrl = (url: string, layerId: string, zoom: number, version?: string) =>
  `${url}${url.includes('?') ? '&' : '?'}iType=EXAMPLE&layerId=${encodeURIComponent(layerId)}&zoom=${zoom}${
    version ? `&v=${encodeURIComponent(version)}` : ''
  }`;

/** The same piece of the map in the zoom level of each quality, side by side to compare */
const QualityExamples = ({ url, version, example, scale, qualities, selected, onSelect }: IQualityExamplesProps) => {
  const { t, i18n } = useTranslation();
  const { token } = theme.useToken();
  const mm = (example.meters * 1000) / scale;
  const format = new Intl.NumberFormat(i18n.language.startsWith('sv') ? 'sv-SE' : 'en-GB', {
    maximumFractionDigits: mm < 10 ? 1 : 0
  });

  return (
    <div style={{ marginTop: 12 }}>
      <Row gutter={[12, 8]}>
        {qualities.map(q => {
          const zoom = Math.min(example.maxZoom, Math.max(example.minZoom, q.zoom));
          const caption = t('mapExport.QualityExampleCaption', { quality: q.label, zoom });
          return (
            <Col key={q.quality} span={12}>
              <ExampleButton
                type="button"
                aria-pressed={q.quality === selected}
                disabled={q.disabled}
                title={caption}
                $selected={q.quality === selected}
                $color={token.colorPrimary}
                $border={token.colorBorder}
                onClick={() => onSelect(q.quality)}
              >
                <ExampleImage src={exampleUrl(url, example.layerId, zoom, version)} alt={caption} loading="lazy" />
              </ExampleButton>
              <Typography.Text strong={q.quality === selected}>{caption}</Typography.Text>
            </Col>
          );
        })}
      </Row>
      <Typography.Text type="secondary">
        {t('mapExport.QualityExamples', { meters: example.meters, mm: format.format(mm), scale: formatScale(scale) })}
      </Typography.Text>
    </div>
  );
};

export default QualityExamples;
