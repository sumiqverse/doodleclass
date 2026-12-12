// @vitest-environment jsdom
import {cleanup,render,screen,waitFor} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {afterEach,expect,it,vi} from 'vitest';
const api=vi.hoisted(()=>({getLearningPreferences:vi.fn(async()=>({level:'beginner',pace:'steady',depth:'detailed'})),setLearningPreferences:vi.fn(async()=>{})}));
vi.mock('../bridge',()=>({bridge:api}));
import LearningSettings from './LearningSettings';
afterEach(()=>{cleanup();vi.clearAllMocks();});
it('restores preferences and saves explicit choices for future detailed lessons',async()=>{
 render(<LearningSettings desktop/>);const user=userEvent.setup();
 await waitFor(()=>expect((screen.getByLabelText('Starting level') as HTMLSelectElement).value).toBe('beginner'));
 await user.selectOptions(screen.getByLabelText('Teaching pace'),'step-by-step');
 await user.selectOptions(screen.getByLabelText('Explanation depth'),'extra-depth');
 await user.click(screen.getByRole('button',{name:'Save learning preferences'}));
 expect(api.setLearningPreferences).toHaveBeenCalledExactlyOnceWith({level:'beginner',pace:'step-by-step',depth:'extra-depth'});
 expect(screen.getByRole('status').textContent).toMatch(/new lessons/i);
 expect(screen.getByText(/detailed explanations remain/i)).toBeTruthy();
});
it('retains editable choices when saving fails and exposes the error',async()=>{
 api.setLearningPreferences.mockRejectedValueOnce(new Error('Storage unavailable'));
 render(<LearningSettings desktop/>);const user=userEvent.setup();
 await waitFor(()=>expect(screen.getByRole('button',{name:'Save learning preferences'}).hasAttribute('disabled')).toBe(false));
 await user.selectOptions(screen.getByLabelText('Starting level'),'advanced');
 await user.click(screen.getByRole('button',{name:'Save learning preferences'}));
 expect((await screen.findByRole('alert')).textContent).toContain('Storage unavailable');
 expect((screen.getByLabelText('Starting level') as HTMLSelectElement).value).toBe('advanced');
});
