import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { Button, Modal, Space, Typography } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';

const Frame = styled.button<{ $width: number; $height: number }>`
  display: block;
  width: ${props => props.$width}px;
  max-width: 100%;
  aspect-ratio: ${props => props.$width} / ${props => props.$height};
  padding: 0;
  border: 1px solid #d9d9d9;
  border-radius: 4px;
  background: #ffffff;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
  cursor: zoom-in;
  overflow: hidden;
  img {
    width: 100%;
    height: 100%;
    display: block;
  }
`;

export interface IPreviewSlide {
  /** SVG of the page */
  svg: string;
  landscape: boolean;
  /** What the page is, e.g. "Bana 3, 2 sidor A4 stående, 1:10 000" */
  label: string;
}

interface IPreviewCarouselProps {
  slides: IPreviewSlide[];
}

/** The pages as a small slideshow (297 x 210 px), a click shows the page large */
const PreviewCarousel = ({ slides }: IPreviewCarouselProps) => {
  const { t } = useTranslation();
  const [selected, setIndex] = useState(0);
  const [large, setLarge] = useState(false);
  const [paused, setPaused] = useState(false);
  const urls = useMemo(
    () => slides.map(slide => URL.createObjectURL(new Blob([slide.svg], { type: 'image/svg+xml' }))),
    [slides]
  );
  useEffect(() => () => urls.forEach(url => URL.revokeObjectURL(url)), [urls]);
  // A new preview can have fewer pages
  const index = urls.length > 0 ? selected % urls.length : 0;

  // Shows the pages one by one until the user steps through them
  useEffect(() => {
    if (paused || large || urls.length < 2) return;
    const timer = setInterval(() => setIndex(i => (i + 1) % urls.length), 3500);
    return () => clearInterval(timer);
  }, [large, paused, urls.length]);

  const step = (delta: number) => {
    setPaused(true);
    setIndex(i => (i + delta + urls.length) % urls.length);
  };

  if (urls.length === 0) return null;
  const slide = slides[index];
  const width = slide.landscape ? 297 : 210;
  const height = slide.landscape ? 210 : 297;
  const pageText = t('mapExport.PreviewPage', { page: index + 1, count: urls.length });
  return (
    <Space vertical size={4} style={{ alignItems: 'center', maxWidth: '100%' }}>
      <Frame
        type="button"
        $width={width}
        $height={height}
        title={t('mapExport.PreviewEnlarge')}
        aria-label={`${pageText}, ${slide.label}, ${t('mapExport.PreviewEnlarge')}`}
        onClick={() => setLarge(true)}
      >
        <img src={urls[index]} alt={`${pageText}, ${slide.label}`} />
      </Frame>
      <Typography.Text type="secondary" style={{ textAlign: 'center', maxWidth: 320 }}>
        {slide.label}
      </Typography.Text>
      {urls.length > 1 ? (
        <Space size={4}>
          <Button
            size="small"
            type="text"
            icon={<LeftOutlined />}
            aria-label={t('mapExport.Back')}
            onClick={() => step(-1)}
          />
          <Typography.Text type="secondary">{pageText}</Typography.Text>
          <Button
            size="small"
            type="text"
            icon={<RightOutlined />}
            aria-label={t('mapExport.Next')}
            onClick={() => step(1)}
          />
        </Space>
      ) : null}
      <Modal
        destroyOnHidden
        open={large}
        footer={null}
        width={slide.landscape ? 'min(96vw, 1200px)' : 'min(96vw, 860px)'}
        title={`${t('mapExport.Preview')} – ${pageText}`}
        onCancel={() => setLarge(false)}
      >
        <Space vertical style={{ width: '100%', alignItems: 'center' }}>
          <Typography.Text type="secondary">{slide.label}</Typography.Text>
          <img
            src={urls[index]}
            alt={`${pageText}, ${slide.label}`}
            style={{ width: '100%', height: 'auto', border: '1px solid #d9d9d9' }}
          />
          {urls.length > 1 ? (
            <Space>
              <Button icon={<LeftOutlined />} onClick={() => step(-1)}>
                {t('mapExport.Back')}
              </Button>
              <Button icon={<RightOutlined />} iconPlacement="end" onClick={() => step(1)}>
                {t('mapExport.Next')}
              </Button>
            </Space>
          ) : null}
        </Space>
      </Modal>
    </Space>
  );
};

export default PreviewCarousel;
