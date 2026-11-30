import { Col, Row, theme, Typography } from 'antd';
import { styled } from 'styled-components';
import { ExampleButton } from './QualityExamples';

const FrameImage = styled.img`
  display: block;
  width: 100%;
  aspect-ratio: 210 / 297;
  object-fit: contain;
  background: #ffffff;
`;

interface IFrameExamplesProps {
  /** mapExport.php */
  url: string;
  /** The map under the frame */
  layerId: string;
  /** In the address, another when the frames are changed */
  version?: string;
  frames: { id: string; label: string }[];
  selected: string | undefined;
  onSelect: (frameId: string) => void;
}

export const frameExampleUrl = (url: string, frameId: string, layerId: string, version?: string) =>
  `${url}${url.includes('?') ? '&' : '?'}iType=FRAME_EXAMPLE&frame=${encodeURIComponent(frameId)}&layerId=${encodeURIComponent(
    layerId
  )}${version ? `&v=${encodeURIComponent(version)}` : ''}`;

/** An A4 page of each frame over the map, side by side, click one to choose it */
const FrameExamples = ({ url, layerId, version, frames, selected, onSelect }: IFrameExamplesProps) => {
  const { token } = theme.useToken();
  return (
    <Row gutter={[12, 8]}>
      {frames.map(frame => (
        <Col key={frame.id} span={12}>
          <ExampleButton
            type="button"
            aria-pressed={frame.id === selected}
            title={frame.label}
            $selected={frame.id === selected}
            $color={token.colorPrimary}
            $border={token.colorBorder}
            onClick={() => onSelect(frame.id)}
          >
            <FrameImage src={frameExampleUrl(url, frame.id, layerId, version)} alt={frame.label} loading="lazy" />
          </ExampleButton>
          <Typography.Text strong={frame.id === selected}>{frame.label}</Typography.Text>
        </Col>
      ))}
    </Row>
  );
};

export default FrameExamples;
