import { useCallback, useState } from 'react';

type UseWorkOrderDetailsNotesComposerParams = {
  notesSectionRef: React.RefObject<HTMLDivElement | null>;
};

export function useWorkOrderDetailsNotesComposer({
  notesSectionRef,
}: UseWorkOrderDetailsNotesComposerParams) {
  const [openNoteFormTrigger, setOpenNoteFormTrigger] = useState(0);
  const [openCaptureTrigger, setOpenCaptureTrigger] = useState(0);

  const openNotesComposer = useCallback(() => {
    setOpenNoteFormTrigger((prev) => prev + 1);
    setTimeout(() => {
      notesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }, [notesSectionRef]);

  const openPhotoCapture = useCallback(() => {
    setOpenNoteFormTrigger((prev) => prev + 1);
    setOpenCaptureTrigger((prev) => prev + 1);
    setTimeout(() => {
      notesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }, [notesSectionRef]);

  return {
    openNoteFormTrigger,
    openCaptureTrigger,
    openNotesComposer,
    openPhotoCapture,
  };
}
