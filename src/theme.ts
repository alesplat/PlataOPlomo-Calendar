import type { SectionColorKey } from './types';

export interface SectionPalette {
  key: SectionColorKey;
  label: string;
  dot: string;
  light: {
    primary: string;
    container: string;
    onContainer: string;
    subtle: string;
  };
  dark: {
    primary: string;
    container: string;
    onContainer: string;
    subtle: string;
  };
}

export const SECTION_PALETTES: Record<SectionColorKey, SectionPalette> = {
  sage: {
    key: 'sage',
    label: 'Salvia',
    dot: '#5A8570',
    light: {
      primary: '#3E6A58',
      container: '#D3E6D8',
      onContainer: '#153326',
      subtle: '#EAF3EC',
    },
    dark: {
      primary: '#98C7B1',
      container: '#264236',
      onContainer: '#D6EFE2',
      subtle: '#1E2D26',
    },
  },
  blue: {
    key: 'blue',
    label: 'Blu polvere',
    dot: '#5B7C9D',
    light: {
      primary: '#416487',
      container: '#D4E3F3',
      onContainer: '#142A40',
      subtle: '#EAF1F9',
    },
    dark: {
      primary: '#9EC2E6',
      container: '#26394D',
      onContainer: '#D8E9FA',
      subtle: '#1E2935',
    },
  },
  terracotta: {
    key: 'terracotta',
    label: 'Terracotta',
    dot: '#B5745A',
    light: {
      primary: '#94563E',
      container: '#F2DDD3',
      onContainer: '#3D1E13',
      subtle: '#FAF0EB',
    },
    dark: {
      primary: '#E5B09B',
      container: '#4B2D22',
      onContainer: '#F9E4DB',
      subtle: '#32221C',
    },
  },
  lavender: {
    key: 'lavender',
    label: 'Lavanda',
    dot: '#8474A8',
    light: {
      primary: '#66578B',
      container: '#E5DEF5',
      onContainer: '#261C3E',
      subtle: '#F3F0FA',
    },
    dark: {
      primary: '#C5B8E8',
      container: '#372E4E',
      onContainer: '#ECE6FA',
      subtle: '#262134',
    },
  },
  ochre: {
    key: 'ochre',
    label: 'Ocra',
    dot: '#A88A48',
    light: {
      primary: '#876B2E',
      container: '#F1E6C8',
      onContainer: '#36280B',
      subtle: '#FAF5E7',
    },
    dark: {
      primary: '#DFC78B',
      container: '#46391C',
      onContainer: '#F7EED7',
      subtle: '#2E2819',
    },
  },
  rose: {
    key: 'rose',
    label: 'Rosa antico',
    dot: '#A86D7C',
    light: {
      primary: '#8C5060',
      container: '#F2DCE2',
      onContainer: '#3B1822',
      subtle: '#FAF0F2',
    },
    dark: {
      primary: '#E2AEBC',
      container: '#4A2932',
      onContainer: '#F9E4E9',
      subtle: '#312025',
    },
  },
};

export const SECTION_COLOR_LIST = Object.values(SECTION_PALETTES);
