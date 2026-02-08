
export enum ReaderMode {
  ASSISTANT = 'ASSISTANT',
  NOTES = 'NOTES',
  BILINGUAL = 'BILINGUAL',
  VISION = 'VISION'
}

export interface Paper {
  id: string;
  title: string;
  authors: string;
  year: number;
  type: string;
  coverStyle: 'green' | 'red' | 'standard';
}
