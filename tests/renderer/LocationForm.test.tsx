import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LocationForm } from '../../src/renderer/components/locations/LocationForm';

// Mock the electronAPI
const mockBrowse = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  (window as any).electronAPI = {
    locations: {
      browse: mockBrowse,
    },
  };
});

describe('LocationForm', () => {
  it('renders create form when no editing location', () => {
    render(
      <LocationForm open={true} onOpenChange={() => {}} onSubmit={async () => {}} />
    );
    expect(screen.getByText('Add Backup Location')).toBeTruthy();
  });

  it('renders edit form when editing location is provided', () => {
    render(
      <LocationForm
        open={true}
        onOpenChange={() => {}}
        onSubmit={async () => {}}
        editingLocation={{
          id: '1',
          name: 'Test Drive',
          path: 'E:\\Backups',
          isActive: true,
          createdAt: '',
          updatedAt: '',
        }}
      />
    );
    expect(screen.getByText('Edit Location')).toBeTruthy();
  });

  it('shows error when submitting with empty name', async () => {
    const onSubmit = vi.fn();
    render(
      <LocationForm open={true} onOpenChange={() => {}} onSubmit={onSubmit} />
    );

    const submitButton = screen.getByText('Add Location');
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(screen.getByText('Name is required')).toBeTruthy();
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('calls browse when browse button is clicked', async () => {
    mockBrowse.mockResolvedValue('D:\\MyBackups');

    render(
      <LocationForm open={true} onOpenChange={() => {}} onSubmit={async () => {}} />
    );

    const browseButton = screen.getByText('Browse');
    fireEvent.click(browseButton);

    await waitFor(() => {
      expect(mockBrowse).toHaveBeenCalled();
    });
  });

  it('displays submission error from onSubmit', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error('Path does not exist'));
    mockBrowse.mockResolvedValue('D:\\Nope');

    render(
      <LocationForm open={true} onOpenChange={() => {}} onSubmit={onSubmit} />
    );

    // Fill in name
    const nameInput = screen.getByPlaceholderText('e.g. External SSD');
    fireEvent.change(nameInput, { target: { value: 'Test' } });

    // Browse to set path
    fireEvent.click(screen.getByText('Browse'));
    await waitFor(() => expect(mockBrowse).toHaveBeenCalled());

    // Submit
    fireEvent.click(screen.getByText('Add Location'));
    await waitFor(() => {
      expect(screen.getByText('Path does not exist')).toBeTruthy();
    });
  });
});
