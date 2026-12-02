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
  teal: {
    key: 'teal',
    label: 'Ottanio',
    dot: '#3D8B8E',
    light: {
      primary: '#2B6E70',
      container: '#CBE8E8',
      onContainer: '#0F3233',
      subtle: '#E6F4F4',
    },
    dark: {
      primary: '#8ACBCE',
      container: '#1F4244',
      onContainer: '#D2F2F2',
      subtle: '#1A2E2F',
    },
  },
  coral: {
    key: 'coral',
    label: 'Corallo',
    dot: '#D46A5E',
    light: {
      primary: '#B24D42',
      container: '#FADBD7',
      onContainer: '#461813',
      subtle: '#FDF0EE',
    },
    dark: {
      primary: '#F2A49B',
      container: '#522722',
      onContainer: '#FDE4E1',
      subtle: '#36201D',
    },
  },
  amber: {
    key: 'amber',
    label: 'Ambra',
    dot: '#C97B36',
    light: {
      primary: '#A35D1E',
      container: '#F8E2CC',
      onContainer: '#3E2006',
      subtle: '#FCF3EA',
    },
    dark: {
      primary: '#EDB682',
      container: '#4F3116',
      onContainer: '#FBE8D6',
      subtle: '#332417',
    },
  },
  indigo: {
    key: 'indigo',
    label: 'Indaco',
    dot: '#5865B5',
    light: {
      primary: '#404D99',
      container: '#DCE0F8',
      onContainer: '#171E47',
      subtle: '#EEF0FC',
    },
    dark: {
      primary: '#A6B0EC',
      container: '#293059',
      onContainer: '#E2E6FC',
      subtle: '#20243C',
    },
  },
  emerald: {
    key: 'emerald',
    label: 'Smeraldo',
    dot: '#3F9668',
    light: {
      primary: '#29754E',
      container: '#CDECD9',
      onContainer: '#0E3320',
      subtle: '#E8F7EE',
    },
    dark: {
      primary: '#89D4AA',
      container: '#1E4630',
      onContainer: '#D4F5E2',
      subtle: '#192F23',
    },
  },
  plum: {
    key: 'plum',
    label: 'Prugna',
    dot: '#9E5C8B',
    light: {
      primary: '#7E406C',
      container: '#F0D9E9',
      onContainer: '#38142E',
      subtle: '#F9EEF6',
    },
    dark: {
      primary: '#DBA2CA',
      container: '#4A253F',
      onContainer: '#F7E3F1',
      subtle: '#311E2B',
    },
  },
  slate: {
    key: 'slate',
    label: 'Ardesia',
    dot: '#667582',
    light: {
      primary: '#4B5A66',
      container: '#DCE3E8',
      onContainer: '#1C252C',
      subtle: '#EEF2F5',
    },
    dark: {
      primary: '#A9B8C4',
      container: '#2E373F',
      onContainer: '#E3EAF0',
      subtle: '#22282D',
    },
  },
  sky: {
    key: 'sky',
    label: 'Cielo',
    dot: '#438CC2',
    light: {
      primary: '#2B6EA0',
      container: '#CFE6F7',
      onContainer: '#0F2D45',
      subtle: '#E9F4FC',
    },
    dark: {
      primary: '#8EC5EE',
      container: '#1F3E57',
      onContainer: '#D8EEFC',
      subtle: '#1A2B3A',
    },
  },
};

export const SECTION_COLOR_LIST = Object.values(SECTION_PALETTES);
