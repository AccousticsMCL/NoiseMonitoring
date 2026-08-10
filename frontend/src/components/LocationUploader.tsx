import { Group, Paper, Stack, Text, TextInput } from "@mantine/core";
import { type FileWithPath } from "@mantine/dropzone";
import { IconFileSpreadsheet } from "@tabler/icons-react";

import DataFileDropzone from "./DataFileDropzone";

export interface LocationUploaderValue {
  label: string;
  file: FileWithPath | null;
}

interface Props {
  index: number;
  value: LocationUploaderValue;
  onChange: (v: LocationUploaderValue) => void;
}

export default function LocationUploader({ index, value, onChange }: Props) {
  return (
    <Paper withBorder p="md" radius="md">
      <Stack gap="sm">
        <Group justify="space-between" align="center">
          <Text fw={600}>Location {index}</Text>
        </Group>

        <TextInput
          label="Label"
          placeholder={`e.g. NML ${index} - North boundary`}
          value={value.label}
          onChange={(e) => onChange({ ...value, label: e.currentTarget.value })}
        />

        <DataFileDropzone
          file={value.file}
          onFileChange={(file) => onChange({ ...value, file })}
          idleIcon={<IconFileSpreadsheet size={32} />}
          idlePrimary="Drop the 15-min noise CSV/XLSX here"
          fileKindLabel="noise"
        />
      </Stack>
    </Paper>
  );
}
