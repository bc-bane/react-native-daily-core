import React, {useState} from 'react';
import type {CallClient} from 'react-native-daily-core';
import {CloudPane, type CloudActivity} from './CloudPane';
import {MediaPane} from './MediaPane';
import {Segmented, Sheet} from './ui';

export function MoreSheet({
  client,
  visible,
  activity,
  onClose,
  onError,
}: {
  client: CallClient;
  visible: boolean;
  activity: CloudActivity;
  onClose: () => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const [page, setPage] = useState<'media' | 'cloud'>('media');
  return (
    <Sheet
      title={page === 'media' ? 'Audio and video' : 'Recording and extras'}
      visible={visible}
      onClose={onClose}
      scroll
      header={
        <Segmented
          value={page}
          onChange={setPage}
          options={[
            {value: 'media', label: 'Media'},
            {value: 'cloud', label: 'Cloud'},
          ]}
        />
      }>
      {page === 'media' ? (
        <MediaPane client={client} onError={onError} />
      ) : (
        <CloudPane client={client} visible={visible} activity={activity} onError={onError} />
      )}
    </Sheet>
  );
}
