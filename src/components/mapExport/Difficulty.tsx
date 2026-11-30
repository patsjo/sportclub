import { Space } from 'antd';
import { styled } from 'styled-components';
import { difficulties, difficultiesArray, DifficultyTypes } from '../../utils/resultConstants';

/** The colours of the difficulties, the same as in the results */
const difficultyColors: Record<DifficultyTypes, string> = {
  [difficulties.green]: 'green',
  [difficulties.white]: 'white',
  [difficulties.yellow]: 'yellow',
  [difficulties.orange]: 'orange',
  [difficulties.red]: 'red',
  [difficulties.purple]: 'purple',
  [difficulties.blue]: 'blue',
  [difficulties.black]: 'black'
} as Record<DifficultyTypes, string>;

const Swatch = styled.span<{ $color: string }>`
  display: inline-block;
  background: ${props => props.$color};
  height: 14px;
  width: 24px;
  border: 1px solid black;
  vertical-align: middle;
`;

/** The colour of the difficulty and its name */
export const DifficultyLabel = ({ difficulty }: { difficulty: DifficultyTypes }) => (
  <Space size={6}>
    <Swatch $color={difficultyColors[difficulty] ?? 'transparent'} />
    <span>{difficulty}</span>
  </Space>
);

export const difficultyOptions = difficultiesArray.map(difficulty => ({
  value: difficulty,
  label: <DifficultyLabel difficulty={difficulty} />
}));
