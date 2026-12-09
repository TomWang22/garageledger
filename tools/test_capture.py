import unittest
from normalize_capture import normalize
class TestCapture(unittest.TestCase):
 def test_reference(self):
  d={'source_url':'https://a9garage.pages.dev/car/test-car','captured_at':'test','headings':['D Test Car','stock vs 3-star max (rank 500 → 1500)'],'tables':[[['Stat','Stock','Max'],['Top Speed (km/h)','200','250'],['Acceleration','40','50'],['Handling','30','40'],['Nitro','50','60']]]}
  c=normalize(d);self.assertEqual(c['max_stars'],3);self.assertEqual(c['max_stats']['rank'],1500);self.assertNotIn('current',c)
  d['tables'][0].pop();self.assertRaises(ValueError,normalize,d)
if __name__=='__main__': unittest.main()
